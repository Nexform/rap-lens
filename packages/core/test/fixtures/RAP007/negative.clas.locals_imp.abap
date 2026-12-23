CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS checkcustomer FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkCustomer.
    METHODS checkamount FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkAmount.
    METHODS checkdate FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDate.
    METHODS checkitems FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkItems.
    METHODS checkstatus FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkStatus.
    METHODS add_error IMPORTING key TYPE ty_key CHANGING failed TYPE ty_failed reported TYPE ty_reported.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    " Only validations are checked.
    APPEND VALUE #( %tky = keys[ 1 ]-%tky ) TO failed-order.
  ENDMETHOD.

  METHOD checkcustomer.
    LOOP AT keys INTO DATA(key).
      APPEND VALUE #( %tky = key-%tky ) TO failed-order.
      APPEND VALUE #( %tky = key-%tky
                      %msg = new_message_with_text( severity = if_abap_behv_message=>severity-error
                                                    text     = 'Enter a customer' ) ) TO reported-order.
    ENDLOOP.
  ENDMETHOD.

  METHOD checkamount.
    " A warning does not stop the save.
    reported-order = VALUE #( FOR key IN keys
      ( %tky = key-%tky
        %msg = new_message_with_text( severity = if_abap_behv_message=>severity-warning text = 'High amount' ) ) ).
  ENDMETHOD.

  METHOD checkdate.
    LOOP AT keys INTO DATA(key).
      add_error( EXPORTING key = key CHANGING failed = failed reported = reported ).
    ENDLOOP.
  ENDMETHOD.

  METHOD checkitems.
    " What an EML statement has rejected is handed on.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order ALL FIELDS WITH CORRESPONDING #( keys ) RESULT DATA(orders) FAILED DATA(read_failed).
    failed = CORRESPONDING #( DEEP read_failed ).
    APPEND LINES OF read_failed-order TO failed-order.
  ENDMETHOD.

  METHOD checkstatus.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order ALL FIELDS WITH CORRESPONDING #( keys ) RESULT DATA(orders) FAILED failed REPORTED reported.
    APPEND VALUE #( %msg = new_message( severity = if_abap_behv_message=>severity-error ) ) TO reported-%other.
  ENDMETHOD.

  METHOD add_error.
    APPEND VALUE #( %tky = key-%tky ) TO failed-order.
  ENDMETHOD.
ENDCLASS.
