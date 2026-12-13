import java.util.ArrayList;
import java.util.List;

/**
 * Backs the help desk's "find a user" box. Staff type a username and get
 * the matching account's email address back.
 *
 * The username comes straight from the search box, so treat it as
 * untrusted input. Fix findEmails so that input can never change the query.
 */
public final class UserSearch {
  private final MiniDb db;

  public UserSearch(MiniDb db) {
    this.db = db;
  }

  /** Returns the email of every account whose username matches exactly. */
  public List<String> findEmails(String username) {
    // VULNERABLE: the username is pasted into the SQL text, so a quote in
    // the input ends the string early and the rest is read as SQL.
    String sql = "SELECT email FROM users WHERE username = '" + username + "'";

    List<String> emails = new ArrayList<>();
    for (MiniDb.Row row : db.query(sql)) {
      emails.add(row.get("email"));
    }
    return emails;
  }
}
