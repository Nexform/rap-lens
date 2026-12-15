package io.github.nexform.raplens;

import com.google.gson.JsonObject;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;
import org.eclipse.lsp4j.services.LanguageClient;
import org.eclipse.lsp4j.services.LanguageServer;

/** The RAP Lens requests on top of standard LSP; see ARCHITECTURE.md section 4.3. */
public final class Protocol {

    private Protocol() {}

    /** The language server: standard LSP plus the flow map of an open behavior definition. */
    public interface Server extends LanguageServer {
        @JsonRequest("rapLens/flowMap")
        CompletableFuture<JsonObject> flowMap(FlowMapParams params);
    }

    /** This client: standard LSP plus the sources of an object that are not open. */
    public interface Client extends LanguageClient {
        @JsonRequest("rapLens/readObject")
        CompletableFuture<List<Source>> readObject(ReadObjectParams params);
    }

    public static final class FlowMapParams {

        public final String uri;
        public final boolean refresh;

        public FlowMapParams(String uri, boolean refresh) {
            this.uri = uri;
            this.refresh = refresh;
        }
    }

    public static final class ReadObjectParams {

        public String type;
        public String name;
        public String near;
    }

    public static final class Source {

        public final String uri;
        public final String text;

        public Source(String uri, String text) {
            this.uri = uri;
            this.text = text;
        }
    }
}
