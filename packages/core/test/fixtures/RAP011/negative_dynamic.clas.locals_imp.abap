CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Order RESULT result.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_instance_features.
    LOOP AT controls INTO DATA(control).
      ASSIGN COMPONENT control-name OF STRUCTURE feature-%action TO FIELD-SYMBOL(<value>).
      <value> = control-value.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.
