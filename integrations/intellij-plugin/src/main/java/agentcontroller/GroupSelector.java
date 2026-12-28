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
import java.util.Set;
import java.util.TreeSet;
import javax.swing.JTree;
import javax.swing.Timer;

/** Agent Sessionsの一覧で、グループの行を選ぶ。入力中の場所は変えない。すべて画面のスレッドで動かす */
final class GroupSelector {
  private static final Logger LOG = Logger.getInstance(GroupSelector.class);
  private static final String TOOL_WINDOW = "air.threads";
  private static final String TREE = "AgentSessionsTree";
  /** 一覧を開いた直後は、まだ行がないことがある */
  private static final int RETRY_MS = 300;
  private static final int ATTEMPTS = 10;

  /** 最後の頼み。続けて届いたら、前のものはやめる */
  private static Object latest;

  private GroupSelector() {}

  static void select(String groupId) {
    Object request = new Object();
    latest = request;
    ToolWindow window = findToolWindow();
    if (window == null) {
      LOG.info("no Agent Sessions tool window");
      return;
    }
    // show はフォーカスを移さない。見えていれば何もしないので、閉じてしまうこともない
    if (window.isVisible()) attempt(request, window, groupId, ATTEMPTS);
    else window.show(() -> attempt(request, window, groupId, ATTEMPTS));
  }

  private static void attempt(Object request, ToolWindow window, String groupId, int left) {
    if (latest != request || window.isDisposed()) return;
    if (left == 0) {
      JTree tree = findTree(window);
      LOG.info(tree == null ? "session list is not found" : "session group is not in the list: " + groupId + ", rows: " + kindsOf(tree));
      return;
    }
    Runnable retry = () -> {
      Timer timer = new Timer(RETRY_MS, e -> attempt(request, window, groupId, left - 1));
      timer.setRepeats(false);
      timer.start();
    };
    JTree tree = findTree(window);
    if (tree == null) {
      retry.run();
      return;
    }
    TreeUtil.promiseSelect(tree, visitor(groupId))
        .onSuccess(path -> {
          if (path == null) UIUtil.invokeLaterIfNeeded(retry);
        })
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

  private static TreeVisitor visitor(String groupId) {
    return path -> {
      Object row = TreeUtil.getLastUserObject(path);
      if (groupId.equals(SessionRow.groupIdOf(row))) return TreeVisitor.Action.INTERRUPT;
      return hasGroups(row) ? TreeVisitor.Action.CONTINUE : TreeVisitor.Action.SKIP_CHILDREN;
    };
  }

  /** 見えている行の種類。会話の内容が入るので、題名は出さない */
  private static Set<String> kindsOf(JTree tree) {
    Set<String> kinds = new TreeSet<>();
    for (int i = 0; i < tree.getRowCount(); i++) kinds.add(SessionRow.kindOf(TreeUtil.getLastUserObject(tree.getPathForRow(i))));
    return kinds;
  }

  /** グループとセッションの下に、グループはない */
  private static boolean hasGroups(Object row) {
    String kind = SessionRow.kindOf(row);
    return !kind.equals("SessionFolder") && !kind.equals("Thread") && !kind.equals("WorktreeThread");
  }
}
