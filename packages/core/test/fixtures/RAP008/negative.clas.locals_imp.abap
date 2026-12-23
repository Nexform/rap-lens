CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS checkcustomer FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkCustomer.
    METHODS checkdate FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDate.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD checkcustomer.
    LOOP AT keys INTO DATA(key).
      APPEND VALUE #( %tky = key-%tky %state_area = 'CHECK_CUSTOMER' ) TO reported-order.
      APPEND VALUE #( %tky = key-%tky ) TO failed-order.
      APPEND VALUE #( %tky        = key-%tky
                      %state_area = 'CHECK_CUSTOMER'
                      %msg        = new_message_with_text( severity = if_abap_behv_message=>severity-error
                                                           text     = 'Enter a customer' ) ) TO reported-order.
    ENDLOOP.
  ENDMETHOD.

  METHOD checkdate.
    " The messages are built elsewhere.
    lcl_check=>dates( EXPORTING keys = keys CHANGING failed = failed reported = reported ).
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
