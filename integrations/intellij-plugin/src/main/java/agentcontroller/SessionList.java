package agentcontroller;

import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.project.ProjectManager;
import com.intellij.openapi.wm.IdeFocusManager;
import com.intellij.openapi.wm.IdeFrame;
import com.intellij.openapi.wm.ToolWindow;
import com.intellij.openapi.wm.ToolWindowManager;
import com.intellij.ui.tree.TreeVisitor;
import com.intellij.util.ui.UIUtil;
import com.intellij.util.ui.tree.TreeUtil;
import java.awt.event.ActionEvent;
import java.awt.event.ActionListener;
import java.awt.event.KeyEvent;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Consumer;
import java.util.function.Predicate;
import javax.swing.JTree;
import javax.swing.KeyStroke;
import javax.swing.Timer;

/** Agent Sessionsの一覧を操作する。すべて画面のスレッドで動かす */
final class SessionList {
  private static final Logger LOG = Logger.getInstance(SessionList.class);
  private static final String TOOL_WINDOW = "air.threads";
  private static final String TREE = "AgentSessionsTree";
  /** 一覧を開いた直後は、まだ行がないことがある */
  private static final int RETRY_MS = 300;
  private static final int ATTEMPTS = 10;

  /** 最後の頼み。続けて届いたら、前のものはやめる */
  private static Request latest;

  private SessionList() {}

  /** グループの行を選ぶ。入力中の場所は変えない */
  static void selectGroup(String groupId) {
    find("group " + groupId, row -> groupId.equals(SessionRow.groupIdOf(row)), true, tree -> {});
  }

  /** セッションの行を選び、Enterを押したときと同じ処理で開く */
  static void openSession(String airId) {
    find("session " + airId, row -> airId.equals(SessionRow.airIdOf(row)), false, SessionList::pressEnter);
  }

  private static void pressEnter(JTree tree) {
    ActionListener enter = tree.getActionForKeyStroke(KeyStroke.getKeyStroke(KeyEvent.VK_ENTER, 0));
    if (enter == null) LOG.info("session list has no Enter action");
    else enter.actionPerformed(new ActionEvent(tree, ActionEvent.ACTION_PERFORMED, null));
  }

  /** 行を探して選び、選べたら then を呼ぶ */
  private static void find(String name, Predicate<Object> wanted, boolean isGroup, Consumer<JTree> then) {
    Request request = new Request(name, wanted, isGroup, then);
    latest = request;
    ToolWindow window = findToolWindow();
    if (window == null) {
      LOG.info("no Agent Sessions tool window");
      return;
    }
    // show はフォーカスを移さない。見えていれば何もしないので、閉じてしまうこともない
    if (window.isVisible()) attempt(request, window, ATTEMPTS);
    else window.show(() -> attempt(request, window, ATTEMPTS));
  }

  private static void attempt(Request request, ToolWindow window, int left) {
    if (latest != request || window.isDisposed()) return;
    JTree tree = findTree(window);
    if (left == 0) {
      LOG.info(tree == null ? "session list is not found" : request.name + " is not in the list, rows: " + kindsOf(tree));
      return;
    }
    Runnable retry = () -> {
      Timer timer = new Timer(RETRY_MS, e -> attempt(request, window, left - 1));
      timer.setRepeats(false);
      timer.start();
    };
    if (tree == null) {
      retry.run();
      return;
    }
    TreeUtil.promiseSelect(tree, visitor(request))
        .onSuccess(path -> UIUtil.invokeLaterIfNeeded(() -> {
          if (path == null) retry.run();
          // 選んだ後にほかの行へ移っていたら、違うものを開いてしまうので何もしない
          else if (latest == request && path.equals(tree.getSelectionPath())) request.then.accept(tree);
          else LOG.info(request.name + " was found, but the selection moved on");
        }))
        .onError(e -> UIUtil.invokeLaterIfNeeded(retry));
  }

  /** 最後に使ったウィンドウのものを優先する */
  private static ToolWindow findToolWindow() {
    IdeFrame frame = IdeFocusManager.getGlobalInstance().getLastFocusedFrame();
    ToolWindow window = frame == null ? null : toolWindowOf(frame.getProject());
    if (window != null) return window;
    for (Project project : ProjectManager.getInstance().getOpenProjects()) {
      window = toolWindowOf(project);
      if (window != null) return window;
    }
    return null;
  }

  private static ToolWindow toolWindowOf(Project project) {
    if (project == null || project.isDisposed()) return null;
    return ToolWindowManager.getInstance(project).getToolWindow(TOOL_WINDOW);
  }

  private static JTree findTree(ToolWindow window) {
    for (JTree tree : UIUtil.findComponentsOfType(window.getComponent(), JTree.class))
      if (isSessionTree(tree.getClass()) && tree.isShowing()) return tree;
    return null;
  }

  /** 実物は AgentSessionsTree を継承した無名クラスなので、親もたどる */
  static boolean isSessionTree(Class<?> type) {
    for (Class<?> c = type; c != null; c = c.getSuperclass()) if (c.getSimpleName().equals(TREE)) return true;
    return false;
  }

  private static TreeVisitor visitor(Request request) {
    return path -> {
      Object row = TreeUtil.getLastUserObject(path);
      if (request.wanted.test(row)) return TreeVisitor.Action.INTERRUPT;
      return mayContain(row, request.isGroup) ? TreeVisitor.Action.CONTINUE : TreeVisitor.Action.SKIP_CHILDREN;
    };
  }

  /** 見えている行の種類。会話の内容が入るので、題名は出さない */
  private static Set<String> kindsOf(JTree tree) {
    Set<String> kinds = new TreeSet<>();
    for (int i = 0; i < tree.getRowCount(); i++) kinds.add(SessionRow.kindOf(TreeUtil.getLastUserObject(tree.getPathForRow(i))));
    return kinds;
  }

  /** セッションの下には、グループもセッションも探さない。グループの下にグループはない */
  private static boolean mayContain(Object row, boolean isGroup) {
    return switch (SessionRow.kindOf(row)) {
      case "Thread", "WorktreeThread" -> false;
      case "SessionFolder" -> !isGroup;
      default -> true;
    };
  }

  private record Request(String name, Predicate<Object> wanted, boolean isGroup, Consumer<JTree> then) {}
}
