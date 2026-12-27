import java.util.ArrayList;
import java.util.List;

/**
 * Reference fix used by CI. The SQL text is fixed and the username travels
 * separately as a bound value, so no input can change the query.
 */
public final class UserSearch {
  private final MiniDb db;

  public UserSearch(MiniDb db) {
    this.db = db;
  }

  /** Returns the email of every account whose username matches exactly. */
  public List<String> findEmails(String username) {
    MiniDb.Prepared statement = db.prepare("SELECT email FROM users WHERE username = ?");
    statement.setString(1, username);

    List<String> emails = new ArrayList<>();
    for (MiniDb.Row row : statement.execute()) {
      emails.add(row.get("email"));
    }
    return emails;
  }
}
