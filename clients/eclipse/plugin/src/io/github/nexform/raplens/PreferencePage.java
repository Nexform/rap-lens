package io.github.nexform.raplens;

import org.eclipse.core.runtime.preferences.InstanceScope;
import org.eclipse.jface.preference.BooleanFieldEditor;
import org.eclipse.jface.preference.FieldEditorPreferencePage;
import org.eclipse.ui.IWorkbench;
import org.eclipse.ui.IWorkbenchPreferencePage;
import org.eclipse.ui.preferences.ScopedPreferenceStore;

/** Preferences > RAP Lens. */
public final class PreferencePage extends FieldEditorPreferencePage implements IWorkbenchPreferencePage {

    public PreferencePage() {
        super(GRID);
        setPreferenceStore(new ScopedPreferenceStore(InstanceScope.INSTANCE, ObjectReader.PLUGIN_ID));
        setDescription(
            "RAP Lens reads the behavior pool, the projection views and the base behavior definition of an " +
                "open behavior definition through the session of ABAP Development Tools, with your " +
                "authorizations. It only reads. A change applies with the next Refresh of the RAP Flow Map."
        );
    }

    @Override
    public void init(IWorkbench workbench) {
        getPreferenceStore().setDefault(ObjectReader.PREFERENCE, true);
    }

    @Override
    protected void createFieldEditors() {
        addField(
            new BooleanFieldEditor(
                ObjectReader.PREFERENCE,
                "&Read objects that are not open through ADT",
                getFieldEditorParent()
            )
        );
    }
}
