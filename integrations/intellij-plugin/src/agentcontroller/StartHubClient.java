package agentcontroller;

import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.startup.ProjectActivity;
import kotlin.Unit;
import kotlin.coroutines.Continuation;

/** プロジェクトが開くと、status-hubにつなぐ。いくつ開いても、つなぐのはIDEで1つだけ */
public final class StartHubClient implements ProjectActivity {
  @Override
  public Object execute(Project project, Continuation<? super Unit> continuation) {
    ApplicationManager.getApplication().getService(HubClient.class);
    return Unit.INSTANCE;
  }
}
