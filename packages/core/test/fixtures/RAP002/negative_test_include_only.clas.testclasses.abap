CLASS ltc_order DEFINITION FINAL FOR TESTING DURATION SHORT RISK LEVEL HARMLESS.
  PRIVATE SECTION.
    METHODS setup.
    METHODS release_sets_status FOR TESTING RAISING cx_static_check.
    METHODS cancel_needs_open_order FOR TESTING.
ENDCLASS.

CLASS ltc_order IMPLEMENTATION.

  METHOD setup.
  ENDMETHOD.

  METHOD release_sets_status.
  ENDMETHOD.

  METHOD cancel_needs_open_order.
  ENDMETHOD.

ENDCLASS.
