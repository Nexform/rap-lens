package io.github.nexform.raplens;

import org.eclipse.core.runtime.ILog;
import org.eclipse.core.runtime.Platform;

/** Writes to the Eclipse error log. */
final class Log {

    private static final ILog LOG = Platform.getLog(Log.class);

    private Log() {}

    static void error(String message, Throwable error) {
        LOG.error(message, error);
    }

    static void info(String message) {
        LOG.info(message);
    }
}
