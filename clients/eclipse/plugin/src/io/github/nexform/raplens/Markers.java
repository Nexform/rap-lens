package io.github.nexform.raplens;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.eclipse.core.resources.IFile;
import org.eclipse.core.resources.IMarker;
import org.eclipse.core.resources.IResource;
import org.eclipse.core.resources.IWorkspace;
import org.eclipse.core.resources.ResourcesPlugin;
import org.eclipse.core.runtime.CoreException;
import org.eclipse.core.runtime.ICoreRunnable;
import org.eclipse.core.runtime.jobs.Job;
import org.eclipse.jface.text.BadLocationException;
import org.eclipse.jface.text.IDocument;
import org.eclipse.lsp4j.Diagnostic;
import org.eclipse.lsp4j.DiagnosticSeverity;
import org.eclipse.lsp4j.MarkupContent;
import org.eclipse.lsp4j.Position;
import org.eclipse.lsp4j.jsonrpc.messages.Either;

/** Shows diagnostics as problem markers of our own type on the file behind an ADT editor. */
final class Markers {

    static final String TYPE = "io.github.nexform.raplens.problem";
    private static final String SOURCE = "RAP Lens";

    private Markers() {}

    static void replace(IFile file, IDocument document, List<Diagnostic> diagnostics) {
        IWorkspace workspace = ResourcesPlugin.getWorkspace();
        Job job = Job.create(
            "Updating RAP Lens markers",
            (ICoreRunnable) monitor -> {
                if (!file.exists()) {
                    return;
                }
                workspace.run(
                    (ICoreRunnable) inner -> {
                        file.deleteMarkers(TYPE, false, IResource.DEPTH_ZERO);
                        for (Diagnostic diagnostic : diagnostics) {
                            file.createMarker(TYPE, attributes(document, diagnostic));
                        }
                    },
                    workspace.getRuleFactory().markerRule(file),
                    IWorkspace.AVOID_UPDATE,
                    monitor
                );
            }
        );
        job.setSystem(true);
        job.schedule();
    }

    static void clear(IFile file) {
        replace(file, null, List.of());
    }

    static int offset(IDocument document, Position position) throws BadLocationException {
        int lineLength = document.getLineInformation(position.getLine()).getLength();
        return document.getLineOffset(position.getLine()) + Math.min(position.getCharacter(), lineLength);
    }

    private static Map<String, Object> attributes(
        IDocument document,
        Diagnostic diagnostic
    ) throws CoreException {
        Map<String, Object> attributes = new HashMap<>();
        String code = text(diagnostic.getCode());
        attributes.put(IMarker.MESSAGE, (code.isEmpty() ? "" : code + ": ") + text(diagnostic.getMessage()));
        attributes.put(IMarker.SEVERITY, severity(diagnostic.getSeverity()));
        attributes.put(IMarker.SOURCE_ID, SOURCE);
        attributes.put(IMarker.LINE_NUMBER, diagnostic.getRange().getStart().getLine() + 1);
        try {
            attributes.put(IMarker.CHAR_START, offset(document, diagnostic.getRange().getStart()));
            attributes.put(IMarker.CHAR_END, offset(document, diagnostic.getRange().getEnd()));
        } catch (BadLocationException e) {
            // The document changed in the meantime; the line number is enough.
        }
        return attributes;
    }

    private static int severity(DiagnosticSeverity severity) {
        if (severity == DiagnosticSeverity.Error) {
            return IMarker.SEVERITY_ERROR;
        }
        return severity == DiagnosticSeverity.Warning ? IMarker.SEVERITY_WARNING : IMarker.SEVERITY_INFO;
    }

    /** Codes and messages are unions in LSP; this reads every shape. */
    private static String text(Object value) {
        if (value instanceof Either<?, ?> either) {
            return text(either.isLeft() ? either.getLeft() : either.getRight());
        }
        if (value instanceof MarkupContent markup) {
            return markup.getValue();
        }
        return value == null ? "" : String.valueOf(value);
    }
}
