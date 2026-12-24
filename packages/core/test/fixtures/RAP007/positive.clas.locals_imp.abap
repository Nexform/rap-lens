CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS checkcustomer FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkCustomer.
    METHODS checkamount FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkAmount.
    METHODS checkdate FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDate.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD checkcustomer.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( CustomerID ) WITH CORRESPONDING #( keys )
      RESULT DATA(orders) REPORTED DATA(read_reported).
    LOOP AT orders INTO DATA(order) WHERE CustomerID IS INITIAL.
      " There is no message in reported.
      APPEND VALUE #( %tky = order-%tky ) TO failed-order.
    ENDLOOP.
  ENDMETHOD.

  METHOD checkamount.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Amount ) WITH CORRESPONDING #( keys )
      RESULT DATA(orders) FAILED DATA(read_failed).
    LOOP AT orders INTO DATA(order) WHERE Amount <= 0.
      INSERT VALUE #( %tky = order-%tky
                      %msg = new_message_with_text( severity = if_abap_behv_message=>severity-error
                                                    text     = 'The amount has failed the check' ) )
        INTO TABLE reported-order.
    ENDLOOP.
  ENDMETHOD.

  METHOD checkdate.
    DATA(message) = new_message( id = 'Z_RL' number = '001' severity = ms-error ).
    reported-order = VALUE #( FOR key IN keys ( %tky = key-%tky %msg = message ) ).
  ENDMETHOD.
ENDCLASS.
