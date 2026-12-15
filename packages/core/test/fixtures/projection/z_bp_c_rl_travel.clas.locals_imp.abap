CLASS lhc_travel DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS augment_create FOR MODIFY
      IMPORTING entities FOR CREATE Travel.
ENDCLASS.

CLASS lhc_travel IMPLEMENTATION.

  METHOD augment_create.
  ENDMETHOD.

ENDCLASS.
