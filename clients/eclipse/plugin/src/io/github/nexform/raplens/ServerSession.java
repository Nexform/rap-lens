package io.github.nexform.raplens;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.eclipse.core.runtime.FileLocator;
import org.eclipse.core.runtime.URIUtil;
import org.eclipse.lsp4j.ClientCapabilities;
import org.eclipse.lsp4j.ClientInfo;
import org.eclipse.lsp4j.InitializeParams;
import org.eclipse.lsp4j.InitializedParams;
import org.eclipse.lsp4j.jsonrpc.Launcher;
import org.eclipse.lsp4j.launch.LSPLauncher;
import org.eclipse.wildwebdeveloper.embedder.node.NodeJSManager;
import org.osgi.framework.FrameworkUtil;

/** One running language server process and the LSP connection to it. */
final class ServerSession {

    /** Overrides the Node.js executable, for troubleshooting: -Draplens.node=/path/to/node */
    private static final String NODE_PROPERTY = "raplens.node";
    private static final String SERVER_SCRIPT = "server/server.cjs";
    private static final int START_TIMEOUT_SECONDS = 30;
    private static final int STOP_TIMEOUT_SECONDS = 2;

    private final Process process;
    private final Protocol.Server server;

    private ServerSession(Process process, Protocol.Server server) {
        this.process = process;
        this.server = server;
    }

    static ServerSession start(Protocol.Client client)
        throws IOException, InterruptedException, ExecutionException, TimeoutException
    {
        Process process = new ProcessBuilder(
            nodeExecutable(),
            bundleFile(SERVER_SCRIPT).toString(),
            "--stdio"
        ).start();
        logErrorOutput(process.getErrorStream());
        Launcher<Protocol.Server> launcher = new LSPLauncher.Builder<Protocol.Server>()
            .setLocalService(client)
            .setRemoteInterface(Protocol.Server.class)
            .setClassLoader(Protocol.class.getClassLoader())
            .setInput(process.getInputStream())
            .setOutput(process.getOutputStream())
            .create();
        Protocol.Server server = launcher.getRemoteProxy();
        launcher.startListening();
        try {
            InitializeParams params = new InitializeParams();
            // The server watches this process and exits with it.
            params.setProcessId((int) ProcessHandle.current().pid());
            params.setClientInfo(new ClientInfo("RAP Lens for Eclipse"));
            params.setCapabilities(new ClientCapabilities());
            server.initialize(params).get(START_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            server.initialized(new InitializedParams());
        } catch (InterruptedException | ExecutionException | TimeoutException e) {
            process.destroy();
            throw e;
        }
        return new ServerSession(process, server);
    }

    Protocol.Server server() {
        return server;
    }

    boolean isAlive() {
        return process.isAlive();
    }

    /** Asks the server to shut down and ends the process in any case. */
    void close() {
        try {
            server.shutdown().get(STOP_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            server.exit();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException | TimeoutException | RuntimeException e) {
            // Not answering is fine: the process ends below.
        } finally {
            process.destroy();
        }
    }

    private static String nodeExecutable() throws IOException {
        String override = System.getProperty(NODE_PROPERTY);
        if (override != null && !override.isBlank()) {
            return override;
        }
        File node = NodeJSManager.getNodeJsLocation();
        if (node == null) {
            throw new IOException(
                "No Node.js runtime found. Install the Node.js embedder of Wild Web Developer."
            );
        }
        return node.getAbsolutePath();
    }

    static Path bundleFile(String path) throws IOException {
        URL entry = FrameworkUtil.getBundle(ServerSession.class).getEntry(path);
        if (entry == null) {
            throw new IOException(path + " is missing from the RAP Lens plug-in");
        }
        try {
            return Path.of(URIUtil.toURI(FileLocator.toFileURL(entry)));
        } catch (URISyntaxException e) {
            throw new IOException(e);
        }
    }

    private static void logErrorOutput(InputStream stream) {
        Thread thread = new Thread(() -> {
            try (
                BufferedReader reader = new BufferedReader(
                    new InputStreamReader(stream, StandardCharsets.UTF_8)
                )
            ) {
                reader.lines().forEach(line -> Log.error("RAP Lens language server: " + line, null));
            } catch (IOException | java.io.UncheckedIOException e) {
                // The stream closes with the process.
            }
        }, "rap-lens-server-errors");
        thread.setDaemon(true);
        thread.start();
    }
}
