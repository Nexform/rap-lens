CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS checkcustomer FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkCustomer.
    METHODS checkdate FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDate.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD checkcustomer.
    LOOP AT keys INTO DATA(key).
      APPEND VALUE #( %tky = key-%tky ) TO failed-order.
      " A message of an earlier check is not removed from its %state_area here.
      APPEND VALUE #( %tky = key-%tky
                      %msg = new_message_with_text( severity = if_abap_behv_message=>severity-error
                                                    text     = 'Enter a customer' ) ) TO reported-order.
    ENDLOOP.
  ENDMETHOD.

  METHOD checkdate.
    DATA line LIKE LINE OF reported-order.
    line-%msg = new_message( id = 'Z_RL' number = '001' severity = if_abap_behv_message=>severity-error ).
    APPEND line TO reported-order.
    APPEND CORRESPONDING #( line ) TO failed-order.
  ENDMETHOD.
ENDCLASS.

CLASS lhc_item DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS checkquantity FOR VALIDATE ON SAVE IMPORTING keys FOR Item~checkQuantity.
ENDCLASS.

CLASS lhc_item IMPLEMENTATION.
  METHOD checkquantity.
    failed-item = VALUE #( FOR key IN keys ( %tky = key-%tky ) ).
    reported-item = VALUE #( FOR key IN keys ( %tky = key-%tky %msg = message ) ).
  ENDMETHOD.
ENDCLASS.
