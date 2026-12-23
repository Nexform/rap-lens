CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS setcurrency FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setCurrency.
    METHODS setdefaults FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setDefaults.
    METHODS checkcustomer FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkCustomer.
    METHODS checkdates FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDates.
    METHODS checkprice FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkPrice.
    METHODS checkitems FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkItems.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD setcurrency.
    " The handler fills Currency itself, if it is empty.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Country Currency ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    LOOP AT orders INTO DATA(order).
      CHECK order-Currency IS INITIAL AND order-Country = 'GR'.
      APPEND VALUE #( %tky = order-%tky Currency = 'EUR' ) TO updates.
    ENDLOOP.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Currency ) WITH updates.
  ENDMETHOD.

  METHOD setdefaults.
    " Runs on create only, so no field is missing among its triggers.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Region ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    DATA(region) = orders[ 1 ]-Region.
  ENDMETHOD.

  METHOD checkcustomer.
    " Name is only read for the message, OrderNo and Plant cannot change, Status is only read.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( CustomerID OrderName OrderNo Plant Status ) WITH CORRESPONDING #( keys )
      RESULT DATA(orders).
    LOOP AT orders INTO DATA(order).
      IF order-CustomerID IS INITIAL AND order-Plant = '0001' AND order-OrderNo > 0.
        DATA(message) = new_message( id = 'Z_RL' number = '001' severity = ms-error v1 = order-OrderName ).
        APPEND VALUE #( %tky = order-%tky ) TO failed-order.
        APPEND VALUE #( %tky = order-%tky %msg = message ) TO reported-order.
      ENDIF.
    ENDLOOP.
  ENDMETHOD.

  METHOD checkdates.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( OrderDate DeliveryDate ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    DATA(is_late) = xsdbool( orders[ 1 ]-orderdate > orders[ 1 ]-deliverydate ).
  ENDMETHOD.

  METHOD checkprice.
    " The trigger update covers every field.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Price Discount ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    DATA(is_free) = xsdbool( orders[ 1 ]-Price <= orders[ 1 ]-Discount ).
  ENDMETHOD.

  METHOD checkitems.
    " Fields of another entity, and ALL FIELDS, say nothing about the fields of the order.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order ALL FIELDS WITH CORRESPONDING #( keys ) RESULT DATA(orders)
      ENTITY Order BY \_Item FIELDS ( Amount ) WITH CORRESPONDING #( keys ) RESULT DATA(items)
      ENTITY Item FIELDS ( Quantity ) WITH CORRESPONDING #( items ) RESULT DATA(quantities).
    DATA(is_empty) = xsdbool( items[ 1 ]-Amount = 0 AND quantities[ 1 ]-Quantity = 0 AND orders[ 1 ]-Region = 'X' ).
  ENDMETHOD.
ENDCLASS.
