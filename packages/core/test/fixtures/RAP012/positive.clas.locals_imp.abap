CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setnumber FOR DETERMINE ON SAVE IMPORTING keys FOR Order~setNumber.
    METHODS post_document.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    post_document( ).
    MODIFY ENTITIES OF z_r_rl_delivery ENTITY Delivery CREATE FROM deliveries.
    COMMIT ENTITIES.
  ENDMETHOD.

  METHOD setnumber.
    ROLLBACK ENTITIES.
  ENDMETHOD.

  METHOD post_document.
    CALL FUNCTION 'BAPI_ACC_DOCUMENT_POST' TABLES return = messages.
    CALL FUNCTION 'BAPI_TRANSACTION_COMMIT'
      EXPORTING
        wait = abap_true.
  ENDMETHOD.
ENDCLASS.

CLASS lsc_order DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.

CLASS lsc_order IMPLEMENTATION.
  METHOD save_modified.
    INSERT z_rl_log FROM TABLE @entries.
    COMMIT WORK AND WAIT.
  ENDMETHOD.
ENDCLASS.
