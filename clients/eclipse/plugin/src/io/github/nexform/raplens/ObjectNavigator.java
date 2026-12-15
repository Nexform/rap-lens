package io.github.nexform.raplens;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import org.eclipse.core.resources.IProject;
import org.eclipse.core.resources.ResourcesPlugin;
import org.eclipse.lsp4j.Position;

/**
 * Opens objects in their ADT editors: a source that was read through ADT and is not open, and an object
 * that a link of the flow map names. Opening follows a click of the developer, so it does not depend on
 * the preference for reading. If ADT needs a logon for it, ADT asks, as for its own navigation.
 */
final class ObjectNavigator {

    /** Where ADT keeps a kind of object below its root, and what it calls the kind. */
    private record Kind(String folder, String type) {}

    private static final Map<String, Kind> KINDS = Map.of(
        "CLAS",
        new Kind("/oo/classes/", "CLAS/OC"),
        "DDLS",
        new Kind("/ddic/ddl/sources/", "DDLS/DF"),
        "BDEF",
        new Kind("/bo/behaviordefinitions/", "BDEF/BDO"),
        "TABL",
        new Kind("/ddic/tables/", "TABL/DT")
    );

    private volatile boolean adtMissing;

    /**
     * Opens an object by type and name. False if that is not possible here; the caller then shows the place
     * that names the object. Call on the UI thread.
     */
    boolean open(IProject project, String type, String name) {
        Kind kind = KINDS.get(type);
        return (
            kind != null &&
            navigate(project, ObjectReader.ROOT + kind.folder + ObjectReader.encode(name), name, kind)
        );
    }

    /**
     * Opens a source that was read through ADT at a position; its URI is adt://<project><resource>. Call
     * on the UI thread.
     */
    boolean reveal(String uri, Position start) {
        int root = uri.indexOf(ObjectReader.ROOT);
        if (!uri.startsWith(ObjectReader.SCHEME) || root < ObjectReader.SCHEME.length()) {
            return false;
        }
        String resource = uri.substring(root);
        for (Kind kind : KINDS.values()) {
            String folder = ObjectReader.ROOT + kind.folder;
            if (resource.startsWith(folder)) {
                IProject project = ResourcesPlugin.getWorkspace()
                    .getRoot()
                    .getProject(uri.substring(ObjectReader.SCHEME.length(), root));
                String name = URLDecoder.decode(
                    resource.substring(folder.length()).split("/", 2)[0],
                    StandardCharsets.UTF_8
                );
                // ADT counts lines from 1 and columns from 0.
                String position = "#start=" + (start.getLine() + 1) + "," + start.getCharacter();
                return project.exists() && navigate(project, resource + position, name, kind);
            }
        }
        return false;
    }

    private boolean navigate(IProject project, String uri, String name, Kind kind) {
        if (adtMissing) {
            return false;
        }
        try {
            Adt.navigate(project, uri, name.toUpperCase(Locale.ROOT), kind.type);
            return true;
        } catch (LinkageError e) {
            // No ADT in this Eclipse, or an ADT with another API.
            adtMissing = true;
            return false;
        } catch (RuntimeException e) {
            Log.info("RAP Lens could not open an object through ADT: " + Adt.describe(e));
            return false;
        }
    }
}
