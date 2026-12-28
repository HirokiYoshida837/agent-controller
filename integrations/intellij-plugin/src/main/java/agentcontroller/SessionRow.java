package agentcontroller;

import com.intellij.ide.util.treeView.NodeDescriptor;

/**
 * Airの一覧の行を読む。行の型はAirの内部のもので、ほかのプラグインには公開されていないため、
 * 名前で見分ける。Airが変わって読めなくなったら、グループではない行として扱う。
 */
final class SessionRow {
  private SessionRow() {}

  /** 行の種類。グループは SessionFolder、セッションは Thread */
  static String kindOf(Object row) {
    Object id = idOf(row);
    return id == null ? "" : id.getClass().getSimpleName();
  }

  /** グループの行ならそのid、それ以外は null */
  static String groupIdOf(Object row) {
    if (!kindOf(row).equals("SessionFolder")) return null;
    try {
      Object folderId = call(idOf(row), "getFolderId");
      return (String) call(folderId, "getValue");
    } catch (ReflectiveOperationException | RuntimeException e) {
      return null;
    }
  }

  /** セッションの行ならAirでのid、それ以外は null */
  static String airIdOf(Object row) {
    String kind = kindOf(row);
    if (!kind.equals("Thread") && !kind.equals("WorktreeThread")) return null;
    try {
      Object identity = call(call(idOf(row), "getRowId"), "getLocalSessionIdentity");
      return (String) call(call(identity, "getLocalSessionId"), "getValue");
    } catch (ReflectiveOperationException | RuntimeException e) {
      return null;
    }
  }

  private static Object idOf(Object row) {
    return row instanceof NodeDescriptor<?> descriptor ? descriptor.getElement() : row;
  }

  private static Object call(Object target, String method) throws ReflectiveOperationException {
    return target.getClass().getMethod(method).invoke(target);
  }
}
