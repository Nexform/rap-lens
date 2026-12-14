package io.github.nexform.raplens;

import org.osgi.framework.BundleActivator;
import org.osgi.framework.BundleContext;

/** Ends the language server when the plug-in stops, for example when it is updated without a restart. */
public final class Activator implements BundleActivator {

    @Override
    public void start(BundleContext context) {
        // Document tracking starts with the workbench, see Startup.
    }

    @Override
    public void stop(BundleContext context) {
        RapLens.get().stop();
    }
}
