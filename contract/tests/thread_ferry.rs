use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        EnvTestConfig, Ledger as _,
    },
    vec, BytesN, Env, Vec,
};
use thread_ferry::{
    Comparison, Error, Key, Point, Segment, ThreadFerry, ThreadFerryClient, GRID, KEEP_LEDGERS,
    MAX_STITCHES,
};

fn env() -> Env {
    Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    })
}

fn line(x: u32, y: u32, u: u32, v: u32) -> Segment {
    Segment {
        from: Point { x, y },
        to: Point { x: u, y: v },
    }
}

/// The three front stitches of the original edition.
fn pqr() -> [Segment; 3] {
    [line(0, 0, 1, 0), line(1, 1, 2, 1), line(2, 2, 3, 2)]
}

fn order_a(env: &Env) -> Vec<Segment> {
    let [p, q, r] = pqr();
    vec![env, p, q, r]
}

fn order_b(env: &Env) -> Vec<Segment> {
    let [p, q, r] = pqr();
    vec![env, r, p, q]
}

fn deploy(env: &Env) -> ThreadFerryClient<'_> {
    let id = env.register(ThreadFerry, (order_a(env), order_b(env)));
    ThreadFerryClient::new(env, &id)
}

#[test]
fn original_edition_has_one_front_and_two_backs() {
    let env = env();
    let edition = deploy(&env).original();

    assert_eq!((edition.a, edition.b), (order_a(&env), order_b(&env)));
    assert!(edition.same_front);
    assert!(edition.only_a.is_empty() && edition.only_b.is_empty());
    assert_eq!(
        edition.back_a,
        vec![&env, line(1, 0, 1, 1), line(2, 1, 2, 2)]
    );
    assert_eq!(
        edition.back_b,
        vec![&env, line(3, 2, 0, 0), line(1, 0, 1, 1)]
    );
    assert_eq!((edition.diagonals_a, edition.diagonals_b), (0, 1));
}

fn check(b: &[Segment]) -> Comparison {
    let env = env();
    let mut order = Vec::new(&env);
    for stitch in b {
        order.push_back(*stitch);
    }
    let found = deploy(&env).check(&order_a(&env), &order);
    // Vectors belong to `env`, so compare what matters before it is dropped.
    assert_eq!(found.back_b.len() + 1, found.b.len());
    found
}

#[test]
fn reversing_a_stitch_keeps_the_front() {
    let [p, q, r] = pqr();
    let flipped = Segment {
        from: q.to,
        to: q.from,
    };
    assert!(check(&[p, flipped, r]).same_front);
}

#[test]
fn a_changed_missing_or_repeated_stitch_is_not_the_same_front() {
    let [p, q, r] = pqr();
    let moved = line(2, 2, 3, 3);

    let changed = check(&[p, q, moved]);
    assert!(!changed.same_front);
    assert_eq!((changed.only_a.len(), changed.only_b.len()), (1, 1));

    let missing = check(&[p, q]);
    assert!(!missing.same_front);
    assert_eq!((missing.only_a.len(), missing.only_b.len()), (1, 0));

    let repeated = check(&[p, q, r, q]);
    assert!(!repeated.same_front);
    assert_eq!((repeated.only_a.len(), repeated.only_b.len()), (0, 1));

    // Same number of stitches, but one thread counted twice and another not at all.
    let swapped = check(&[p, q, q]);
    assert!(!swapped.same_front);
    assert_eq!((swapped.only_a.len(), swapped.only_b.len()), (1, 1));
}

#[test]
fn a_crossing_from_a_hole_to_itself_is_not_diagonal() {
    let found = check(&[line(0, 0, 1, 1), line(1, 1, 2, 2)]);
    assert_eq!(found.back_b.get(0), Some(line(1, 1, 1, 1)));
    assert_eq!(found.diagonals_b, 0);
}

#[test]
fn invalid_orders_are_refused() {
    let env = env();
    let client = deploy(&env);
    let good = order_a(&env);
    let mut too_many = Vec::new(&env);
    for _ in 0..=MAX_STITCHES {
        too_many.push_back(pqr()[0]);
    }
    for (bad, error) in [
        (Vec::new(&env), Error::NoStitches),
        (too_many, Error::TooManyStitches),
        (vec![&env, line(0, 0, GRID, 0)], Error::OffGrid),
        (vec![&env, line(0, GRID, 1, 0)], Error::OffGrid),
        (vec![&env, line(2, 2, 2, 2)], Error::ZeroLength),
    ] {
        assert_eq!(client.try_check(&good, &bad), Err(Ok(error)));
        assert_eq!(client.try_check(&bad, &good), Err(Ok(error)));
        assert_eq!(client.try_publish(&good, &bad), Err(Ok(error)));
    }
}

#[test]
#[should_panic]
fn an_invalid_original_cannot_be_deployed() {
    let env = env();
    env.register(ThreadFerry, (Vec::<Segment>::new(&env), order_a(&env)));
}

#[test]
fn a_published_comparison_can_be_read_by_its_id() {
    let env = env();
    env.ledger().set_sequence_number(500);
    env.ledger().set_timestamp(1_000);
    let client = deploy(&env);
    let (a, b) = (order_a(&env), order_b(&env));

    let id = client.publish(&a, &b);
    let record = client.read(&id).unwrap();

    assert_eq!(record.comparison, client.check(&a, &b));
    assert_eq!((record.ledger, record.timestamp), (500, 1_000));
}

#[test]
fn publishing_again_keeps_the_first_record() {
    let env = env();
    env.ledger().set_sequence_number(500);
    let client = deploy(&env);
    let (a, b) = (order_a(&env), order_b(&env));
    let first = client.publish(&a, &b);

    env.ledger().set_sequence_number(900);
    assert_eq!(client.publish(&a, &b), first);
    assert_eq!(client.read(&first).unwrap().ledger, 500);
    assert_ne!(client.publish(&b, &a), first);
}

#[test]
fn the_id_is_the_hash_of_the_two_orders() {
    let env = env();
    let id = deploy(&env).publish(&order_a(&env), &order_b(&env));
    // The web app and `npm run verify` recompute this value; see tests/model.test.ts.
    let expected = BytesN::from_array(
        &env,
        &[
            153, 132, 238, 142, 1, 144, 140, 77, 138, 180, 124, 128, 215, 78, 138, 101, 95, 119,
            197, 187, 204, 139, 190, 204, 217, 135, 213, 210, 193, 191, 180, 46,
        ],
    );
    assert_eq!(id, expected);
}

#[test]
fn unknown_ids_read_as_nothing() {
    let env = env();
    assert_eq!(deploy(&env).read(&BytesN::from_array(&env, &[7; 32])), None);
}

#[test]
fn the_contract_and_each_record_are_kept_live() {
    let env = env();
    let client = deploy(&env);
    let instance = env.as_contract(&client.address, || env.storage().instance().get_ttl());
    assert_eq!(instance, KEEP_LEDGERS);

    let id = client.publish(&order_a(&env), &order_b(&env));
    let record = env.as_contract(&client.address, || {
        env.storage()
            .persistent()
            .get_ttl(&Key::Drawing(id.clone()))
    });
    assert_eq!(record, KEEP_LEDGERS);
}
