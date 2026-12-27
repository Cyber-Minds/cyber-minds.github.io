import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A tiny in-memory stand-in for a SQL database, so this challenge needs no
 * driver and no network. You do not need to change this file.
 *
 * It understands one statement shape:
 *
 *   SELECT <columns or *> FROM users [WHERE <condition>]
 *
 * A condition compares columns and 'quoted text' with =, joined by AND / OR,
 * with optional parentheses. Inside quoted text, '' stands for one quote.
 * Everything after -- is a comment, as in real SQL.
 *
 * query(sql) runs SQL text exactly as written.
 * prepare(sql) treats each ? as a value slot that setString() fills in.
 * A bound value is always data: it is never read as SQL.
 */
public final class MiniDb {

  /** One result row: column name to value. */
  public static final class Row {
    private final Map<String, String> values;

    Row(Map<String, String> values) {
      this.values = values;
    }

    public String get(String column) {
      return values.get(column);
    }

    @Override
    public String toString() {
      return values.toString();
    }
  }

  /** A statement with ? slots, filled with setString(index, value). */
  public final class Prepared {
    private final List<Token> tokens;
    private final String[] params;

    Prepared(List<Token> tokens) {
      this.tokens = tokens;
      int slots = 0;
      for (Token token : tokens) {
        if (token.type == Type.PARAM) slots += 1;
      }
      this.params = new String[slots];
    }

    /** Fills slot number {@code index}, counting from 1 as JDBC does. */
    public Prepared setString(int index, String value) {
      if (index < 1 || index > params.length) {
        throw new IllegalArgumentException("no ? slot number " + index);
      }
      params[index - 1] = value;
      return this;
    }

    public List<Row> execute() {
      for (int i = 0; i < params.length; i += 1) {
        if (params[i] == null) throw new IllegalStateException("? slot " + (i + 1) + " was never set");
      }
      preparedQueries += 1;
      return run(tokens, params);
    }
  }

  private static final String[] COLUMNS = {"id", "username", "email", "role"};
  private final List<Map<String, String>> users = new ArrayList<>();
  private int rawQueries;
  private int preparedQueries;

  /** A database holding the synthetic sample accounts used by the tests. */
  public static MiniDb withSampleUsers() {
    MiniDb db = new MiniDb();
    db.addUser("1", "alice", "alice@example.test", "user");
    db.addUser("2", "bob", "bob@example.test", "user");
    db.addUser("3", "o'brien", "obrien@example.test", "user");
    db.addUser("4", "helpdesk-admin", "admin@example.test", "admin");
    return db;
  }

  public void addUser(String id, String username, String email, String role) {
    Map<String, String> row = new LinkedHashMap<>();
    row.put("id", id);
    row.put("username", username);
    row.put("email", email);
    row.put("role", role);
    users.add(row);
  }

  /** Runs SQL text exactly as written. */
  public List<Row> query(String sql) {
    rawQueries += 1;
    return run(tokenize(sql), new String[0]);
  }

  public Prepared prepare(String sql) {
    return new Prepared(tokenize(sql));
  }

  /** How many times query() ran raw SQL text. */
  public int rawQueryCount() {
    return rawQueries;
  }

  /** How many times a prepared statement ran. */
  public int preparedQueryCount() {
    return preparedQueries;
  }

  // ---- tokenizer -----------------------------------------------------------

  private enum Type { WORD, TEXT, SYMBOL, PARAM, END }

  private static final class Token {
    final Type type;
    final String text;

    Token(Type type, String text) {
      this.type = type;
      this.text = text;
    }
  }

  private static List<Token> tokenize(String sql) {
    List<Token> tokens = new ArrayList<>();
    int i = 0;
    while (i < sql.length()) {
      char c = sql.charAt(i);
      if (Character.isWhitespace(c)) {
        i += 1;
      } else if (c == '-' && i + 1 < sql.length() && sql.charAt(i + 1) == '-') {
        while (i < sql.length() && sql.charAt(i) != '\n') i += 1;
      } else if (c == '\'') {
        StringBuilder text = new StringBuilder();
        i += 1;
        while (true) {
          if (i >= sql.length()) throw new IllegalArgumentException("SQL syntax error: unterminated quoted text");
          char d = sql.charAt(i);
          if (d == '\'') {
            if (i + 1 < sql.length() && sql.charAt(i + 1) == '\'') {
              text.append('\'');
              i += 2;
              continue;
            }
            i += 1;
            break;
          }
          text.append(d);
          i += 1;
        }
        tokens.add(new Token(Type.TEXT, text.toString()));
      } else if (Character.isLetterOrDigit(c) || c == '_') {
        int start = i;
        while (i < sql.length() && (Character.isLetterOrDigit(sql.charAt(i)) || sql.charAt(i) == '_')) i += 1;
        tokens.add(new Token(Type.WORD, sql.substring(start, i)));
      } else if (c == '?') {
        tokens.add(new Token(Type.PARAM, "?"));
        i += 1;
      } else if ("=,*()".indexOf(c) >= 0) {
        tokens.add(new Token(Type.SYMBOL, String.valueOf(c)));
        i += 1;
      } else {
        throw new IllegalArgumentException("SQL syntax error near '" + c + "'");
      }
    }
    tokens.add(new Token(Type.END, ""));
    return tokens;
  }

  // ---- parser and evaluator ------------------------------------------------

  private interface Condition {
    boolean test(Map<String, String> row);
  }

  private interface Operand {
    String value(Map<String, String> row);
  }

  private List<Row> run(List<Token> tokens, String[] params) {
    Parser parser = new Parser(tokens, params);
    parser.keyword("SELECT");
    List<String> columns = parser.columns();
    parser.keyword("FROM");
    parser.keyword("users");
    Condition where = row -> true;
    if (parser.peekKeyword("WHERE")) {
      parser.keyword("WHERE");
      where = parser.or();
    }
    parser.end();

    List<Row> result = new ArrayList<>();
    for (Map<String, String> user : users) {
      if (!where.test(user)) continue;
      Map<String, String> picked = new LinkedHashMap<>();
      for (String column : columns) picked.put(column, user.get(column));
      result.add(new Row(picked));
    }
    return result;
  }

  private static final class Parser {
    private final List<Token> tokens;
    private final String[] params;
    private int position;
    private int nextParam;

    Parser(List<Token> tokens, String[] params) {
      this.tokens = tokens;
      this.params = params;
    }

    private Token peek() {
      return tokens.get(position);
    }

    private Token next() {
      return tokens.get(position++);
    }

    private IllegalArgumentException error(String expected) {
      Token token = peek();
      String found = token.type == Type.END ? "end of query" : "'" + token.text + "'";
      return new IllegalArgumentException("SQL syntax error: expected " + expected + " but found " + found);
    }

    boolean peekKeyword(String word) {
      return peek().type == Type.WORD && peek().text.equalsIgnoreCase(word);
    }

    void keyword(String word) {
      if (!peekKeyword(word)) throw error(word);
      next();
    }

    private boolean peekSymbol(String symbol) {
      return peek().type == Type.SYMBOL && peek().text.equals(symbol);
    }

    private void symbol(String symbol) {
      if (!peekSymbol(symbol)) throw error("'" + symbol + "'");
      next();
    }

    void end() {
      if (peek().type != Type.END) throw error("end of query");
    }

    List<String> columns() {
      List<String> columns = new ArrayList<>();
      if (peekSymbol("*")) {
        next();
        for (String column : COLUMNS) columns.add(column);
        return columns;
      }
      do {
        if (!columns.isEmpty()) symbol(",");
        columns.add(column(next()));
      } while (peekSymbol(","));
      return columns;
    }

    private static String column(Token token) {
      for (String column : COLUMNS) {
        if (token.type == Type.WORD && column.equalsIgnoreCase(token.text)) return column;
      }
      throw new IllegalArgumentException("SQL error: no column named '" + token.text + "'");
    }

    Condition or() {
      Condition left = and();
      while (peekKeyword("OR")) {
        next();
        Condition l = left;
        Condition r = and();
        left = row -> l.test(row) || r.test(row);
      }
      return left;
    }

    private Condition and() {
      Condition left = comparison();
      while (peekKeyword("AND")) {
        next();
        Condition l = left;
        Condition r = comparison();
        left = row -> l.test(row) && r.test(row);
      }
      return left;
    }

    private Condition comparison() {
      if (peekSymbol("(")) {
        next();
        Condition inner = or();
        symbol(")");
        return inner;
      }
      Operand left = operand();
      symbol("=");
      Operand right = operand();
      return row -> {
        String a = left.value(row);
        return a != null && a.equals(right.value(row));
      };
    }

    private Operand operand() {
      Token token = next();
      if (token.type == Type.TEXT) return row -> token.text;
      if (token.type == Type.PARAM) {
        String bound = params[nextParam++];
        return row -> bound;
      }
      if (token.type == Type.WORD && token.text.chars().allMatch(Character::isDigit)) return row -> token.text;
      if (token.type == Type.WORD) {
        String column = column(token);
        return row -> row.get(column);
      }
      position -= 1;
      throw error("a column, a number or quoted text");
    }
  }
}
