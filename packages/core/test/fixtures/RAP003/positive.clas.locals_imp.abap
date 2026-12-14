CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION
      IMPORTING keys REQUEST requested_authorizations FOR Order RESULT result.
    METHODS setdefaults FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setDefaults.
    METHODS validatecustomer FOR VALIDATE ON SAVE IMPORTING keys FOR Order~validateCustomer.
    METHODS validatestatus FOR VALIDATE ON SAVE IMPORTING keys FOR Order~validateStatus.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_instance_authorizations.
  ENDMETHOD.

  METHOD setdefaults.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order
        UPDATE FIELDS ( Status )
        WITH VALUE #( FOR key IN keys ( %tky = key-%tky Status = 'N' ) ).
  ENDMETHOD.

  METHOD validatecustomer.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( CustomerID ) WITH CORRESPONDING #( keys )
      RESULT DATA(orders).
  ENDMETHOD.

  METHOD validatestatus.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order
        UPDATE FIELDS ( Status )
        WITH VALUE #( FOR key IN keys ( %tky = key-%tky Status = 'E' ) ).
  ENDMETHOD.
ENDCLASS.
