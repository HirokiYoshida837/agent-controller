package agentcontroller;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * status-hubから届いたイベントを読み、頼みを渡す。
 * 頼みはACPのsessionIdで届くので、一緒に流れてくる情報から、Airの中でのidを覚えておいて置き換える。
 */
final class HubEvents {
  private final Consumer<String> onGroup;
  private final Consumer<String> onSession;
  private final Consumer<String> onUnknown;
  /** [agent, sessionId] -> Airの中でのid */
  private final Map<List<String>, String> airIds = new HashMap<>();

  /** onUnknown には、Airの中でのidが分からなかったセッションのsessionIdを渡す */
  HubEvents(Consumer<String> onGroup, Consumer<String> onSession, Consumer<String> onUnknown) {
    this.onGroup = onGroup;
    this.onSession = onSession;
    this.onUnknown = onUnknown;
  }

  void accept(String event, String json) {
    JsonObject data = JsonParser.parseString(json).getAsJsonObject();
    switch (event) {
      case "snapshot" -> {
        airIds.clear();
        for (JsonElement each : data.getAsJsonArray("sessions")) {
          JsonObject session = each.getAsJsonObject();
          if (session.has("info")) airIds.put(keyOf(session), text(session.getAsJsonObject("info"), "airId"));
        }
      }
      case "info" -> airIds.put(keyOf(data), text(data, "airId"));
      case "status" -> {
        if (text(data, "state").equals("ended")) airIds.remove(keyOf(data));
      }
      case "select-group" -> onGroup.accept(text(data, "groupId"));
      case "open" -> {
        String airId = airIds.get(keyOf(data));
        if (airId == null) onUnknown.accept(text(data, "sessionId"));
        else onSession.accept(airId);
      }
      default -> {}
    }
  }

  private static List<String> keyOf(JsonObject session) {
    return List.of(text(session, "agent"), text(session, "sessionId"));
  }

  private static String text(JsonObject object, String name) {
    return object.get(name).getAsString();
  }
}
