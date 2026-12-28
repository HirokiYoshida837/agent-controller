package agentcontroller;

import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.components.Service;
import com.intellij.openapi.diagnostic.Logger;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;

/** status-hubにつなぎ、グループを選ぶ頼みと、セッションを開く頼みを受け取る。切れたらつなぎ直す */
@Service
public final class HubClient implements Disposable {
  private static final Logger LOG = Logger.getInstance(HubClient.class);
  private static final String URL =
      System.getProperty("agentController.hub", "http://127.0.0.1:4700/status/stream");
  private static final int CONNECT_MS = 2_000;
  private static final int RECONNECT_MS = 2_000;
  /** status-hubは15秒ごとにpingを送る。これだけ何も届かなければ切れたとみなす */
  private static final int SILENCE_MS = 40_000;

  private final Thread thread = new Thread(this::run, "agent-controller status-hub");
  private volatile boolean disposed;
  private volatile HttpURLConnection connection;

  public HubClient() {
    thread.setDaemon(true);
    thread.start();
  }

  @Override
  public void dispose() {
    disposed = true;
    thread.interrupt();
    HttpURLConnection current = connection;
    // 読み取り中の切断は待たされることがあるので、画面のスレッドでは行わない
    if (current != null) ApplicationManager.getApplication().executeOnPooledThread(current::disconnect);
  }

  private void run() {
    while (!disposed) {
      try {
        connection = (HttpURLConnection) URI.create(URL).toURL().openConnection(Proxy.NO_PROXY);
        connection.setConnectTimeout(CONNECT_MS);
        connection.setReadTimeout(SILENCE_MS);
        try (BufferedReader reader =
            new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
          LOG.info("connected to status-hub");
          read(reader, new HubEvents(
              onScreen(SessionList::selectGroup),
              onScreen(SessionList::openSession),
              sessionId -> LOG.info("session is not known to Air: " + sessionId)));
        }
      } catch (RuntimeException e) {
        LOG.info("could not read events from status-hub", e);
      } catch (IOException e) {
        // status-hubを動かしていないだけのことが多いので、ログを増やさない
        LOG.debug("status-hub is not available", e);
      } finally {
        if (connection != null) connection.disconnect();
      }
      try {
        Thread.sleep(RECONNECT_MS);
      } catch (InterruptedException e) {
        return;
      }
    }
  }

  private static Consumer<String> onScreen(Consumer<String> action) {
    return id -> ApplicationManager.getApplication().invokeLater(() -> action.accept(id));
  }

  /** SSEを終わりまで読み、イベントを1つずつ渡す */
  static void read(BufferedReader reader, HubEvents events) throws IOException {
    String event = "";
    for (String line; (line = reader.readLine()) != null; ) {
      if (line.isEmpty()) event = "";
      else if (line.startsWith("event: ")) event = line.substring("event: ".length());
      else if (line.startsWith("data: ")) events.accept(event, line.substring("data: ".length()));
    }
  }
}
