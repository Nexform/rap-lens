package io.github.nexform.raplens;

import java.io.IOException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;
import org.eclipse.core.resources.IFile;
import org.eclipse.core.resources.IProject;
import org.eclipse.core.runtime.Platform;

/**
 * Answers rapLens/readObject: the sources of an object that are not open, read through ADT's own session
 * with the developer's authorizations. RAP Lens holds no credentials, opens no connection of its own and
 * only sends GET requests. Without ADT, without a session or with the preference switched off, nothing is
 * read and the object shows as unresolved.
 */
final class ObjectReader {

    static final String PLUGIN_ID = "io.github.nexform.raplens";
    /** Preference: read objects that are not open through ADT. On unless the developer switches it off. */
    static final String PREFERENCE = "readThroughAdt";
    /** Scheme of the URIs that sources read through ADT carry: adt://<project><resource>. */
    static final String SCHEME = "adt://";
    static final String ROOT = "/sap/bc/adt";

    /** What the developer would see on opening the object: its inactive version if it has one. */
    private static final String VERSION = "?version=inactive";

    /** One source of an object: its ADT resource, and the name of the file ADT keeps it in while it is open. */
    private record Part(String resource, String file) {}

    /** Requests go one after the other: on the test system, sending them at the same time gained nothing. */
    private final ExecutorService reader = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "rap-lens-adt");
        thread.setDaemon(true);
        return thread;
    });
    private final AtomicBoolean failureLogged = new AtomicBoolean();
    private volatile boolean adtMissing;

    /**
     * The sources of the object that are not among the open files of its project. The open ones reach the
     * server as documents, with their unsaved edits.
     */
    CompletableFuture<List<Protocol.Source>> read(
        Protocol.ReadObjectParams params,
        IProject project,
        Supplier<Collection<IFile>> openFiles
    ) {
        boolean enabled = Platform.getPreferencesService().getBoolean(PLUGIN_ID, PREFERENCE, true, null);
        if (adtMissing || !enabled || params.type == null || params.name == null) {
            return CompletableFuture.completedFuture(List.of());
        }
        return CompletableFuture.supplyAsync(() -> readNow(params, project, openFiles), reader);
    }

    private List<Protocol.Source> readNow(
        Protocol.ReadObjectParams params,
        IProject project,
        Supplier<Collection<IFile>> openFiles
    ) {
        List<Protocol.Source> sources = new ArrayList<>();
        String name = params.name.toLowerCase(Locale.ROOT);
        try {
            String destination = Adt.sessionOf(project);
            if (destination == null) {
                return sources;
            }
            for (Part part : partsOf(params.type, name)) {
                if (
                    openFiles
                        .get()
                        .stream()
                        .anyMatch(file -> holds(file, name, part))
                ) {
                    continue;
                }
                String text = readPart(destination, part);
                if (text != null) {
                    sources.add(new Protocol.Source(SCHEME + project.getName() + part.resource, text));
                }
            }
        } catch (LinkageError e) {
            // No ADT in this Eclipse, or an ADT with another API: RAP Lens works from open editors only.
            adtMissing = true;
            Log.info("RAP Lens does not read through ADT in this Eclipse: " + e.getClass().getSimpleName());
        } catch (RuntimeException e) {
            logOnce(e);
        }
        return sources;
    }

    /** Null if the source is not readable, for example without authorization (HTTP 403) or if it does not exist. */
    private String readPart(String destination, Part part) {
        try {
            return Adt.read(destination, part.resource + VERSION);
        } catch (IOException | RuntimeException e) {
            logOnce(e);
            return null;
        }
    }

    /** One line per Eclipse session is enough to tell why objects stay unresolved. */
    private void logOnce(Exception error) {
        if (failureLogged.compareAndSet(false, true)) {
            Log.info("RAP Lens could not read an object through ADT: " + Adt.describe(error));
        }
    }

    /** The sources RAP Lens needs of an object. A behavior pool has its handler classes in its local types. */
    private static List<Part> partsOf(String type, String name) {
        String encoded = encode(name);
        return switch (type) {
            case "CLAS" -> List.of(
                new Part(ROOT + "/oo/classes/" + encoded + "/includes/definitions", "definitions"),
                new Part(ROOT + "/oo/classes/" + encoded + "/includes/implementations", "implementations")
            );
            case "DDLS" -> List.of(new Part(ROOT + "/ddic/ddl/sources/" + encoded + "/source/main", name));
            case "BDEF" -> List.of(
                new Part(ROOT + "/bo/behaviordefinitions/" + encoded + "/source/main", name)
            );
            default -> List.of();
        };
    }

    /**
     * Whether an open file is this source. ADT keeps an open source in a file below a folder with the name
     * of the object: classes/<class>/includes/implementations.acinc, sources/<view>/<view>.asddls,
     * bdef/<name>/<name>.asbdef. A behavior definition has the name of its root view, so the extension
     * tells the two apart.
     */
    private static boolean holds(IFile file, String name, Part part) {
        List<String> segments = Arrays.stream(file.getProjectRelativePath().segments())
            .map(ObjectReader::decode)
            .toList();
        if (segments.isEmpty() || !segments.subList(0, segments.size() - 1).contains(name)) {
            return false;
        }
        String fileName = segments.get(segments.size() - 1);
        int dot = fileName.lastIndexOf('.');
        String stem = dot > 0 ? fileName.substring(0, dot) : fileName;
        boolean isBdefFile = dot > 0 && RapLens.BDEF_EXTENSIONS.contains(fileName.substring(dot + 1));
        boolean isBdefResource = part.resource.contains("/behaviordefinitions/");
        return stem.equals(part.file) && isBdefFile == isBdefResource;
    }

    /** An object name as ADT writes it in a resource path: lower case, %2fdmo%2fname for /dmo/name. */
    static String encode(String name) {
        return URLEncoder.encode(name.toLowerCase(Locale.ROOT), StandardCharsets.UTF_8).toLowerCase(
            Locale.ROOT
        );
    }

    /** A namespace is part of the file name in encoded form: %2fdmo%2fname for /dmo/name. */
    private static String decode(String segment) {
        try {
            return URLDecoder.decode(segment, StandardCharsets.UTF_8).toLowerCase(Locale.ROOT);
        } catch (IllegalArgumentException e) {
            return segment.toLowerCase(Locale.ROOT);
        }
    }
}
