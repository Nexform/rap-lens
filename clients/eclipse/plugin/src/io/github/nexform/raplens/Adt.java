package io.github.nexform.raplens;

import com.sap.adt.communication.message.IMessageBody;
import com.sap.adt.communication.resources.AdtRestResourceFactory;
import com.sap.adt.communication.resources.IRestResource;
import com.sap.adt.communication.resources.ResourceException;
import com.sap.adt.compatibility.filter.AdtCompatibleRestResourceFilterFactory;
import com.sap.adt.compatibility.filter.IAdtCompatibleRestResourceFilter;
import com.sap.adt.destinations.logon.AdtLogonServiceFactory;
import com.sap.adt.tools.core.model.adtcore.IAdtCoreFactory;
import com.sap.adt.tools.core.model.adtcore.IAdtObjectReference;
import com.sap.adt.tools.core.project.AdtProjectServiceFactory;
import com.sap.adt.tools.core.ui.navigation.AdtNavigationServiceFactory;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.eclipse.core.resources.IProject;
import org.eclipse.core.runtime.NullProgressMonitor;

/**
 * Every call into ADT's Java API is in this class. ADT is an optional dependency of the plug-in: in an
 * Eclipse without ADT, or with an ADT whose API differs, a call fails with a LinkageError, which callers
 * take as "no ADT here". Only packages that the ADT bundles export as API are used; see ARCHITECTURE.md
 * section 9, C1.
 */
final class Adt {

    private static final String TEXT = "text/plain";

    private Adt() {}

    /**
     * The destination of an ABAP project if ADT has a session for it, otherwise null. Asking never opens a
     * logon dialog.
     */
    static String sessionOf(IProject project) {
        String destination = AdtProjectServiceFactory.createProjectService().getDestinationId(project);
        boolean loggedOn =
            destination != null && AdtLogonServiceFactory.createLogonService().isLoggedOn(destination);
        return loggedOn ? destination : null;
    }

    /**
     * Reads a text resource with a GET request in a stateless session of ADT: no lock and no change of the
     * object. Null if the resource has no content.
     */
    static String read(String destination, String uri) throws IOException {
        IRestResource resource =
            AdtRestResourceFactory.createRestResourceFactory().createResourceWithStatelessSession(
                URI.create(uri),
                destination
            );
        IAdtCompatibleRestResourceFilter filter = AdtCompatibleRestResourceFilterFactory.createFilter(TEXT);
        resource.addRequestFilter(filter);
        resource.addResponseFilter(filter);
        IMessageBody body = resource.get(new NullProgressMonitor(), IMessageBody.class);
        if (body == null) {
            return null;
        }
        try (InputStream content = body.getContent()) {
            return new String(content.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    /**
     * Opens the object behind an ADT resource in its editor; a fragment such as #start=10,0 places the
     * cursor. Call on the UI thread. The reference comes from the factory of the package model.adtcore:
     * the class AdtObjectReference, which other plug-ins use here, is not exported as API.
     */
    static void navigate(IProject project, String uri, String name, String type) {
        IAdtObjectReference reference = IAdtCoreFactory.eINSTANCE.createAdtObjectReference();
        reference.setUri(uri);
        reference.setName(name);
        reference.setType(type);
        AdtNavigationServiceFactory.createNavigationService().navigate(project, reference, true);
    }

    /** The class of an error and its HTTP status if it has one; never its message, which can name a system. */
    static String describe(Throwable error) {
        String status =
            error instanceof ResourceException resource ? " (HTTP " + resource.getStatus() + ")" : "";
        return error.getClass().getSimpleName() + status;
    }
}
