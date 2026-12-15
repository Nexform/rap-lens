package io.github.nexform.raplens;

import com.google.gson.JsonObject;
import java.io.IOException;
import java.net.URI;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import org.eclipse.core.filebuffers.FileBuffers;
import org.eclipse.core.filebuffers.IFileBuffer;
import org.eclipse.core.filebuffers.IFileBufferListener;
import org.eclipse.core.filebuffers.ITextFileBuffer;
import org.eclipse.core.filebuffers.ITextFileBufferManager;
import org.eclipse.core.resources.IFile;
import org.eclipse.core.resources.IMarker;
import org.eclipse.core.resources.IProject;
import org.eclipse.core.runtime.Adapters;
import org.eclipse.core.runtime.CoreException;
import org.eclipse.core.runtime.IPath;
import org.eclipse.jface.text.BadLocationException;
import org.eclipse.jface.text.DocumentEvent;
import org.eclipse.jface.text.IDocument;
import org.eclipse.jface.text.IDocumentListener;
import org.eclipse.lsp4j.DidChangeTextDocumentParams;
import org.eclipse.lsp4j.DidCloseTextDocumentParams;
import org.eclipse.lsp4j.DidOpenTextDocumentParams;
import org.eclipse.lsp4j.MessageActionItem;
import org.eclipse.lsp4j.MessageParams;
import org.eclipse.lsp4j.MessageType;
import org.eclipse.lsp4j.Position;
import org.eclipse.lsp4j.PublishDiagnosticsParams;
import org.eclipse.lsp4j.ShowMessageRequestParams;
import org.eclipse.lsp4j.TextDocumentContentChangeEvent;
import org.eclipse.lsp4j.TextDocumentIdentifier;
import org.eclipse.lsp4j.TextDocumentItem;
import org.eclipse.lsp4j.VersionedTextDocumentIdentifier;
import org.eclipse.ui.IEditorPart;
import org.eclipse.ui.IEditorReference;
import org.eclipse.ui.IWorkbenchPage;
import org.eclipse.ui.ide.IDE;
import org.eclipse.ui.texteditor.ITextEditor;

/**
 * The Eclipse client. ADT keeps every open source in a text file buffer below
 * the project's ".adt" folder, so the client follows file buffers: it sends
 * their text to the language server and shows diagnostics as markers. For
 * that it uses only the Eclipse text and resource API. What is not open is
 * read through ADT by {@link ObjectReader}.
 */
public final class RapLens implements IFileBufferListener, Protocol.Client {

    private static final RapLens INSTANCE = new RapLens();
    private static final String ADT_FOLDER = ".adt";
    static final Set<String> BDEF_EXTENSIONS = Set.of("asbdef", "apbdef");
    private static final int CHANGE_DELAY_MS = 300;
    private static final int MAX_SERVER_STARTS = 3;

    /** One ADT source that is open in a file buffer. */
    private static final class Tracked {

        final String uri;
        final IFile file;
        final IDocument document;
        final boolean bdef;
        final AtomicInteger version = new AtomicInteger(1);
        final AtomicBoolean changePending = new AtomicBoolean();
        IDocumentListener listener;
        /** Whether the server knows the document. Worker thread only. */
        boolean open;

        Tracked(String uri, IFile file, IDocument document, boolean bdef) {
            this.uri = uri;
            this.file = file;
            this.document = document;
            this.bdef = bdef;
        }
    }

    private final Map<IFileBuffer, Tracked> byBuffer = new ConcurrentHashMap<>();
    private final Map<String, Tracked> byUri = new ConcurrentHashMap<>();
    private final List<Consumer<String>> analysisListeners = new CopyOnWriteArrayList<>();
    private final AtomicBoolean started = new AtomicBoolean();
    private final ObjectReader objectReader = new ObjectReader();
    private final ObjectNavigator objectNavigator = new ObjectNavigator();
    /** All traffic to the server goes through this one thread, which keeps messages in order. */
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "rap-lens");
        thread.setDaemon(true);
        return thread;
    });
    private ServerSession session;
    private int serverStarts;
    private volatile String failure;

    private RapLens() {}

    public static RapLens get() {
        return INSTANCE;
    }

    /** Starts following file buffers. The server starts with the first behavior definition. */
    void start() {
        if (started.compareAndSet(false, true)) {
            ITextFileBufferManager manager = FileBuffers.getTextFileBufferManager();
            manager.addFileBufferListener(this);
            Arrays.stream(manager.getFileBuffers()).forEach(this::bufferCreated);
        }
    }

    /** Stops following file buffers and ends the language server. Called when the plug-in stops. */
    void stop() {
        if (!started.compareAndSet(true, false)) {
            return;
        }
        ITextFileBufferManager manager = FileBuffers.getTextFileBufferManager();
        if (manager != null) {
            manager.removeFileBufferListener(this);
        }
        byBuffer.values().forEach(tracked -> tracked.document.removeDocumentListener(tracked.listener));
        byBuffer.clear();
        byUri.clear();
        worker.execute(() -> {
            if (session != null) {
                session.close();
                session = null;
            }
        });
    }

    /** Listeners get the URI of each document whose analysis has just finished. */
    void addAnalysisListener(Consumer<String> listener) {
        analysisListeners.add(listener);
    }

    void removeAnalysisListener(Consumer<String> listener) {
        analysisListeners.remove(listener);
    }

    /** Why the language server is not running, or null. */
    String failure() {
        return failure;
    }

    /** The URI of the behavior definition shown in an editor, if it is one. */
    Optional<String> behaviorDefinitionOf(IEditorPart editor) {
        IFile file = fileOf(editor);
        return byUri
            .values()
            .stream()
            .filter(tracked -> tracked.bdef && tracked.file.equals(file))
            .map(tracked -> tracked.uri)
            .findFirst();
    }

    CompletableFuture<JsonObject> flowMap(String uri, boolean refresh) {
        CompletableFuture<JsonObject> result = new CompletableFuture<>();
        worker.execute(() -> {
            if (refresh) {
                // Refresh is the user's way to try again after the server has failed.
                serverStarts = 0;
            }
            synchronize();
            if (session == null) {
                result.completeExceptionally(
                    new IllegalStateException(
                        failure == null ? "The language server is not running." : failure
                    )
                );
                return;
            }
            session
                .server()
                .flowMap(new Protocol.FlowMapParams(uri, refresh))
                .whenComplete((graph, error) -> {
                    if (error == null) {
                        result.complete(graph);
                    } else {
                        result.completeExceptionally(error);
                    }
                });
        });
        return result;
    }

    /**
     * Shows a place of a source in its editor. If the place names an object (type and name, otherwise
     * null), that object is opened instead where ADT can do it. Call on the UI thread.
     */
    void reveal(
        IWorkbenchPage page,
        String uri,
        Position start,
        Position end,
        String objectType,
        String objectName
    ) {
        Tracked tracked = byUri.get(uri);
        if (tracked == null) {
            // A source that was read through ADT and is not open in an editor.
            objectNavigator.reveal(uri, start);
            return;
        }
        if (
            objectType != null &&
            objectName != null &&
            objectNavigator.open(tracked.file.getProject(), objectType, objectName)
        ) {
            return;
        }
        try {
            int from = Markers.offset(tracked.document, start);
            int length = Math.max(0, Markers.offset(tracked.document, end) - from);
            for (IEditorReference reference : page.getEditorReferences()) {
                IEditorPart editor = reference.getEditor(false);
                ITextEditor textEditor = Adapters.adapt(editor, ITextEditor.class);
                if (textEditor != null && tracked.file.equals(fileOf(editor))) {
                    page.activate(editor);
                    textEditor.selectAndReveal(from, length);
                    return;
                }
            }
            // Not the visible page of any editor, for example an include of a class: let the editor navigate.
            IMarker marker = tracked.file.createMarker(
                IMarker.TEXT,
                Map.of(IMarker.CHAR_START, from, IMarker.CHAR_END, from + length)
            );
            try {
                IDE.openEditor(page, marker, true);
            } finally {
                marker.delete();
            }
        } catch (BadLocationException | CoreException e) {
            Log.error("RAP Lens cannot show " + uri, e);
        }
    }

    private static IFile fileOf(IEditorPart editor) {
        ITextEditor textEditor = Adapters.adapt(editor, ITextEditor.class);
        return textEditor == null ? null : Adapters.adapt(textEditor.getEditorInput(), IFile.class);
    }

    // ---- File buffers ----

    @Override
    public void bufferCreated(IFileBuffer buffer) {
        IPath location = buffer.getLocation();
        if (
            !(buffer instanceof ITextFileBuffer textBuffer) ||
            location == null ||
            !Arrays.asList(location.segments()).contains(ADT_FOLDER)
        ) {
            return;
        }
        IFile file = FileBuffers.getWorkspaceFileAtLocation(location);
        if (file == null || byBuffer.containsKey(buffer)) {
            return;
        }
        URI locationUri = file.getLocationURI();
        String uri = locationUri == null ? "platform:/resource" + file.getFullPath() : locationUri.toString();
        String extension =
            file.getFileExtension() == null ? "" : file.getFileExtension().toLowerCase(Locale.ROOT);
        Tracked tracked = new Tracked(
            uri,
            file,
            textBuffer.getDocument(),
            BDEF_EXTENSIONS.contains(extension)
        );
        tracked.listener = new IDocumentListener() {
            @Override
            public void documentAboutToBeChanged(DocumentEvent event) {
                // Only the result matters.
            }

            @Override
            public void documentChanged(DocumentEvent event) {
                if (tracked.changePending.compareAndSet(false, true)) {
                    worker.schedule(() -> sendChange(tracked), CHANGE_DELAY_MS, TimeUnit.MILLISECONDS);
                }
            }
        };
        tracked.document.addDocumentListener(tracked.listener);
        byBuffer.put(buffer, tracked);
        byUri.put(uri, tracked);
        worker.execute(this::synchronize);
    }

    @Override
    public void bufferDisposed(IFileBuffer buffer) {
        Tracked tracked = byBuffer.remove(buffer);
        if (tracked == null) {
            return;
        }
        byUri.remove(tracked.uri, tracked);
        tracked.document.removeDocumentListener(tracked.listener);
        Markers.clear(tracked.file);
        worker.execute(() -> {
            if (session != null && tracked.open) {
                session
                    .server()
                    .getTextDocumentService()
                    .didClose(new DidCloseTextDocumentParams(new TextDocumentIdentifier(tracked.uri)));
            }
        });
    }

    @Override
    public void bufferContentAboutToBeReplaced(IFileBuffer buffer) {
        // The document listener reports the new content.
    }

    @Override
    public void bufferContentReplaced(IFileBuffer buffer) {
        // The document listener reports the new content.
    }

    @Override
    public void stateChanging(IFileBuffer buffer) {
        // Not relevant: only the text matters.
    }

    @Override
    public void dirtyStateChanged(IFileBuffer buffer, boolean isDirty) {
        // Not relevant: unsaved text is analyzed as well.
    }

    @Override
    public void stateValidationChanged(IFileBuffer buffer, boolean isStateValidated) {
        // Not relevant.
    }

    @Override
    public void underlyingFileMoved(IFileBuffer buffer, IPath path) {
        // ADT sources are not moved in the workspace.
    }

    @Override
    public void underlyingFileDeleted(IFileBuffer buffer) {
        // bufferDisposed follows.
    }

    @Override
    public void stateChangeFailed(IFileBuffer buffer) {
        // Not relevant.
    }

    // ---- Worker thread ----

    /** Starts the server if a behavior definition is open, and sends every document the server does not know yet. */
    private void synchronize() {
        if (session != null && !session.isAlive()) {
            session = null;
            byUri.values().forEach(tracked -> tracked.open = false);
        }
        if (session == null) {
            if (
                serverStarts >= MAX_SERVER_STARTS ||
                byUri
                    .values()
                    .stream()
                    .noneMatch(tracked -> tracked.bdef)
            ) {
                return;
            }
            serverStarts++;
            try {
                session = ServerSession.start(this);
                failure = null;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } catch (
                IOException
                | ExecutionException
                | TimeoutException
                | RuntimeException
                | LinkageError e
            ) {
                failure = "The RAP Lens language server did not start: " + e.getMessage();
                Log.error(failure, e);
                return;
            }
        }
        for (Tracked tracked : byUri.values()) {
            if (!tracked.open) {
                tracked.open = true;
                session
                    .server()
                    .getTextDocumentService()
                    .didOpen(
                        new DidOpenTextDocumentParams(
                            new TextDocumentItem(
                                tracked.uri,
                                tracked.bdef ? "bdef" : "abap",
                                tracked.version.get(),
                                tracked.document.get()
                            )
                        )
                    );
            }
        }
    }

    private void sendChange(Tracked tracked) {
        tracked.changePending.set(false);
        if (session == null || !tracked.open || byUri.get(tracked.uri) != tracked) {
            return;
        }
        session
            .server()
            .getTextDocumentService()
            .didChange(
                new DidChangeTextDocumentParams(
                    new VersionedTextDocumentIdentifier(tracked.uri, tracked.version.incrementAndGet()),
                    List.of(new TextDocumentContentChangeEvent(tracked.document.get()))
                )
            );
    }

    // ---- Requests and notifications from the server ----

    @Override
    public void publishDiagnostics(PublishDiagnosticsParams params) {
        Tracked tracked = byUri.get(params.getUri());
        if (tracked != null) {
            Markers.replace(tracked.file, tracked.document, params.getDiagnostics());
        }
        analysisListeners.forEach(listener -> listener.accept(params.getUri()));
    }

    /** Open sources reach the server as documents; the rest of an object is read through ADT. */
    @Override
    public CompletableFuture<List<Protocol.Source>> readObject(Protocol.ReadObjectParams params) {
        Tracked near = params.near == null ? null : byUri.get(params.near);
        if (near == null) {
            return CompletableFuture.completedFuture(List.of());
        }
        IProject project = near.file.getProject();
        return objectReader.read(params, project, () ->
            byUri
                .values()
                .stream()
                .map(tracked -> tracked.file)
                .filter(file -> project.equals(file.getProject()))
                .toList()
        );
    }

    @Override
    public void telemetryEvent(Object object) {
        // RAP Lens has no telemetry.
    }

    @Override
    public void showMessage(MessageParams params) {
        logMessage(params);
    }

    @Override
    public CompletableFuture<MessageActionItem> showMessageRequest(ShowMessageRequestParams params) {
        return CompletableFuture.completedFuture(null);
    }

    @Override
    public void logMessage(MessageParams params) {
        if (params.getType() == MessageType.Error) {
            Log.error("RAP Lens language server: " + params.getMessage(), null);
        }
    }
}
