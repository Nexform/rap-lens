CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS calculatetotal FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateTotal.
    METHODS checkdates FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDates.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD calculatetotal.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Quantity Price Discount ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order UPDATE FIELDS ( Total )
      WITH VALUE #( FOR order IN orders
                    ( %tky = order-%tky Total = order-Quantity * order-Price - order-Discount ) ).
  ENDMETHOD.

  METHOD checkdates.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( OrderDate DeliveryDate ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    LOOP AT orders INTO DATA(order).
      IF order-OrderDate > order-DeliveryDate.
        APPEND VALUE #( %tky = order-%tky ) TO failed-order.
        APPEND VALUE #( %tky = order-%tky %msg = message ) TO reported-order.
      ENDIF.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.
