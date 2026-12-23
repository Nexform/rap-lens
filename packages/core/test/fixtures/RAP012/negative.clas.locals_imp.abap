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
  ENDMETHOD.

  METHOD setnumber.
    " A secondary connection is a transaction of its own.
    COMMIT CONNECTION r3$log.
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
