package io.github.nexform.raplens;

import org.eclipse.ui.IStartup;

/** Starts document tracking with the workbench, so diagnostics need no user action. */
public final class Startup implements IStartup {

    @Override
    public void earlyStartup() {
        RapLens.get().start();
    }
}
