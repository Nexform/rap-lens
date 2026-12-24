CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setnumber FOR DETERMINE ON SAVE IMPORTING keys FOR Order~setNumber.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    " COMMIT WORK in a comment or a text is not a statement.
    DATA(text) = 'COMMIT WORK'.
    " In a session of its own, the commit does not end this transaction.
    CALL FUNCTION 'BAPI_ACC_DOCUMENT_POST' DESTINATION 'NONE' TABLES return = messages.
    CALL FUNCTION 'BAPI_TRANSACTION_COMMIT' DESTINATION 'NONE' EXPORTING wait = abap_true.
    CALL FUNCTION 'Z_RL_LOG' EXPORTING text = 'Not IN UPDATE TASK'.
  ENDMETHOD.

  METHOD setnumber.
    " A secondary connection is a transaction of its own.
    COMMIT CONNECTION r3$log.
  ENDMETHOD.
ENDCLASS.

CLASS lsc_order DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS adjust_numbers REDEFINITION.
    METHODS save_modified REDEFINITION.
ENDCLASS.

CLASS lsc_order IMPLEMENTATION.
  METHOD adjust_numbers.
    CALL FUNCTION 'Z_RL_POST' IN UPDATE TASK TABLES entries = entries.
  ENDMETHOD.

  METHOD save_modified.
    " In the save phase, work for the commit may be registered.
    CALL FUNCTION 'Z_RL_POST' IN UPDATE TASK TABLES entries = entries.
    CALL FUNCTION 'Z_RL_NOTIFY' IN BACKGROUND UNIT unit EXPORTING order_id = order_id.
  ENDMETHOD.
ENDCLASS.

CLASS lcl_job DEFINITION.
  PUBLIC SECTION.
    METHODS run.
ENDCLASS.

CLASS lcl_job IMPLEMENTATION.
  METHOD run.
    " Not a handler or saver class: it may run in a transaction of its own.
    COMMIT WORK.
  ENDMETHOD.
ENDCLASS.
