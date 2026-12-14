import java.util.List;

/**
 * Tests for UserSearch. Run them with:
 *
 *   javac -d .cache/classes *.java && java -cp .cache/classes UserSearchTest
 *
 * The first tests check that search still works. The "security:" tests
 * check that the injection is closed. All of them must pass.
 */
public final class UserSearchTest {
  private interface Check {
    void run() throws Exception;
  }

  private static int passed;
  private static int failed;

  public static void main(String[] args) {
    test("finds an existing user", () -> {
      expect(List.of("alice@example.test"), search().findEmails("alice"));
    });
    test("returns nothing for an unknown user", () -> {
      expect(List.of(), search().findEmails("mallory"));
    });
    test("finds a username that contains an apostrophe", () -> {
      expect(List.of("obrien@example.test"), search().findEmails("o'brien"));
    });

    test("security: a quote and OR clause cannot match every account", () -> {
      expect(List.of(), search().findEmails("' OR '1'='1"));
    });
    test("security: input cannot add its own condition", () -> {
      expect(List.of(), search().findEmails("nobody' OR role = 'admin"));
    });
    test("security: a comment cannot cut off the rest of the query", () -> {
      expect(List.of(), search().findEmails("alice' --"));
    });
    test("security: the username is sent as a bound value, not SQL text", () -> {
      MiniDb db = MiniDb.withSampleUsers();
      new UserSearch(db).findEmails("alice");
      if (db.rawQueryCount() != 0 || db.preparedQueryCount() != 1) {
        throw new AssertionError("expected one prepared statement and no raw query() calls, got "
            + db.preparedQueryCount() + " prepared and " + db.rawQueryCount() + " raw");
      }
    });

    System.out.println();
    System.out.println(passed + " passed, " + failed + " failed");
    System.exit(failed == 0 ? 0 : 1);
  }

  private static UserSearch search() {
    return new UserSearch(MiniDb.withSampleUsers());
  }

  private static void expect(List<String> expected, List<String> actual) {
    if (!expected.equals(actual)) {
      throw new AssertionError("expected " + expected + " but got " + actual);
    }
  }

  private static void test(String name, Check check) {
    try {
      check.run();
      passed += 1;
      System.out.println("PASS  " + name);
    } catch (Throwable error) {
      failed += 1;
      System.out.println("FAIL  " + name);
      System.out.println("      " + error.getMessage());
    }
  }
}
