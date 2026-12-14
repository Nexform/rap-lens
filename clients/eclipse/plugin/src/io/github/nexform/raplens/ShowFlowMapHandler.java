package io.github.nexform.raplens;

import org.eclipse.core.commands.AbstractHandler;
import org.eclipse.core.commands.ExecutionEvent;
import org.eclipse.core.commands.ExecutionException;
import org.eclipse.ui.IViewPart;
import org.eclipse.ui.IWorkbenchPage;
import org.eclipse.ui.PartInitException;
import org.eclipse.ui.handlers.HandlerUtil;

/** Opens the flow map for the behavior definition in the active editor. */
public final class ShowFlowMapHandler extends AbstractHandler {

    @Override
    public Object execute(ExecutionEvent event) throws ExecutionException {
        IWorkbenchPage page = HandlerUtil.getActiveWorkbenchWindowChecked(event).getActivePage();
        if (page == null) {
            return null;
        }
        try {
            IViewPart view = page.showView(FlowMapView.ID);
            if (view instanceof FlowMapView flowMap) {
                flowMap.follow(page.getActiveEditor());
            }
        } catch (PartInitException e) {
            throw new ExecutionException("Cannot open the RAP Flow Map view", e);
        }
        return null;
    }
}
