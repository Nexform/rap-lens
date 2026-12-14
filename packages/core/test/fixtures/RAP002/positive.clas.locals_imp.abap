CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION
      IMPORTING keys REQUEST requested_authorizations FOR Order RESULT result.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release RESULT result.
    METHODS setdefaults FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setDefaults.
    METHODS validatecustomer FOR VALIDATE ON SAVE IMPORTING keys FOR Order~validateCustomer.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_instance_authorizations.
  ENDMETHOD.
  METHOD release.
  ENDMETHOD.
  METHOD setdefaults.
  ENDMETHOD.
  METHOD validatecustomer.
  ENDMETHOD.
ENDCLASS.
