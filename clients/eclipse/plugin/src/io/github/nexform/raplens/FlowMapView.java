package io.github.nexform.raplens;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.function.Consumer;
import org.eclipse.lsp4j.Position;
import org.eclipse.swt.SWT;
import org.eclipse.swt.SWTError;
import org.eclipse.swt.browser.Browser;
import org.eclipse.swt.browser.BrowserFunction;
import org.eclipse.swt.graphics.Color;
import org.eclipse.swt.widgets.Composite;
import org.eclipse.swt.widgets.Display;
import org.eclipse.swt.widgets.Label;
import org.eclipse.ui.IEditorPart;
import org.eclipse.ui.IPartListener2;
import org.eclipse.ui.IWorkbenchPartReference;
import org.eclipse.ui.part.ViewPart;

/**
 * Shows the flow map of the behavior definition in the active editor. The UI
 * is the shared webview bundle; this class is only the host side of its bridge.
 */
public final class FlowMapView extends ViewPart {

    public static final String ID = "io.github.nexform.raplens.flowMap";
    private static final String HOST_FUNCTION = "rapLensHost";

    private final RapLens rapLens = RapLens.get();
    private Browser browser;
    /** Kept apart from the browser, which other threads must not ask once it is disposed. */
    private Display display;
    private boolean pageReady;
    private volatile String target;
    private int requests;
    private final Consumer<String> onAnalysis = uri -> {
        if (uri.equals(target)) {
            onUiThread(() -> load(false));
        }
    };
    private final IPartListener2 onPartActivated = new IPartListener2() {
        @Override
        public void partActivated(IWorkbenchPartReference reference) {
            if (reference.getPart(false) instanceof IEditorPart editor) {
                follow(editor);
            }
        }
    };

    @Override
    public void createPartControl(Composite parent) {
        display = parent.getDisplay();
        try {
            browser = new Browser(parent, SWT.NONE);
            new BrowserFunction(browser, HOST_FUNCTION) {
                @Override
                public Object function(Object[] arguments) {
                    if (arguments.length > 0) {
                        try {
                            receive(String.valueOf(arguments[0]));
                        } catch (RuntimeException e) {
                            // A message this version cannot read must not end in the page as a script error.
                            Log.error("RAP Lens cannot handle a message of the flow map", e);
                        }
                    }
                    return null;
                }
            };
            browser.setText(page());
        } catch (SWTError | IOException e) {
            Log.error("RAP Lens cannot create the flow map view", e);
            new Label(parent, SWT.WRAP).setText(
                "The flow map needs the embedded browser, which is not available: " + e.getMessage()
            );
            return;
        }
        rapLens.start();
        rapLens.addAnalysisListener(onAnalysis);
        getSite().getPage().addPartListener(onPartActivated);
        follow(getSite().getPage().getActiveEditor());
    }

    /** Switches the map to the behavior definition in the given editor; other editors leave it as it is. */
    void follow(IEditorPart editor) {
        if (editor != null) {
            rapLens.behaviorDefinitionOf(editor).ifPresent(uri -> {
                target = uri;
                load(false);
            });
        }
    }

    @Override
    public void setFocus() {
        if (browser != null && !browser.isDisposed()) {
            browser.setFocus();
        }
    }

    @Override
    public void dispose() {
        rapLens.removeAnalysisListener(onAnalysis);
        getSite().getPage().removePartListener(onPartActivated);
        super.dispose();
    }

    /** The shared UI bundle, inlined into one page that needs no network and no file access. */
    private static String page() throws IOException {
        String style = Files.readString(ServerSession.bundleFile("web/flowmap.css"), StandardCharsets.UTF_8);
        String script = Files.readString(ServerSession.bundleFile("web/flowmap.js"), StandardCharsets.UTF_8);
        return (
            "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"UTF-8\">" +
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';\">" +
            "<style>" +
            style +
            "</style></head><body><div id=\"app\"></div><script>" +
            script +
            "</script></body></html>"
        );
    }

    /** A message from the page: ready, refresh or reveal. A place to reveal can name an object to open. */
    private void receive(String json) {
        JsonObject message = JsonParser.parseString(json).getAsJsonObject();
        String type = message.has("type") ? message.get("type").getAsString() : "";
        switch (type) {
            case "ready" -> {
                pageReady = true;
                JsonObject theme = new JsonObject();
                theme.addProperty("type", "theme");
                theme.addProperty("dark", isDark(browser.getParent().getBackground()));
                send(theme);
                load(false);
            }
            case "refresh" -> load(true);
            case "reveal" -> {
                JsonObject location = message.getAsJsonObject("location");
                JsonObject range = location.getAsJsonObject("range");
                JsonObject named = location.has("object") ? location.getAsJsonObject("object") : null;
                rapLens.reveal(
                    getSite().getPage(),
                    location.get("uri").getAsString(),
                    position(range.getAsJsonObject("start")),
                    position(range.getAsJsonObject("end")),
                    named == null ? null : named.get("type").getAsString(),
                    named == null ? null : named.get("name").getAsString()
                );
            }
            default -> {
                // Unknown messages from a newer UI bundle are ignored.
            }
        }
    }

    /** Runs on the UI thread, unless the view or the workbench is gone by then. */
    private void onUiThread(Runnable action) {
        if (display == null || display.isDisposed()) {
            return;
        }
        display.asyncExec(() -> {
            if (browser != null && !browser.isDisposed()) {
                action.run();
            }
        });
    }

    private void load(boolean refresh) {
        if (!pageReady || browser.isDisposed()) {
            return;
        }
        String uri = target;
        if (uri == null) {
            send(empty(rapLens.failure()));
            return;
        }
        int request = ++requests;
        JsonObject loading = new JsonObject();
        loading.addProperty("type", "loading");
        loading.addProperty("uri", uri);
        send(loading);
        rapLens.flowMap(uri, refresh).whenComplete((result, error) ->
            onUiThread(() -> {
                if (request != requests) {
                    return;
                }
                if (error != null) {
                    Throwable cause = error.getCause() == null ? error : error.getCause();
                    send(empty("RAP Lens could not build the flow map: " + cause.getMessage()));
                } else if (result == null) {
                    send(empty(null));
                } else {
                    JsonObject message = new JsonObject();
                    message.addProperty("type", "flowMap");
                    message.add("result", result);
                    send(message);
                }
            })
        );
    }

    private void send(JsonElement message) {
        if (!browser.isDisposed()) {
            // JSON is valid JavaScript except for these two line separators.
            String script = message.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            browser.execute("window.rapLensReceive(" + script + ");");
        }
    }

    private static JsonObject empty(String text) {
        JsonObject message = new JsonObject();
        message.addProperty("type", "empty");
        if (text != null) {
            message.addProperty("text", text);
        }
        return message;
    }

    private static Position position(JsonObject json) {
        return new Position(json.get("line").getAsInt(), json.get("character").getAsInt());
    }

    private static boolean isDark(Color color) {
        return (color.getRed() * 299 + color.getGreen() * 587 + color.getBlue() * 114) / 1000 < 128;
    }
}
