CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS calculatetotal FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateTotal.
    METHODS releaseitems FOR MODIFY IMPORTING keys FOR ACTION Order~releaseItems.
    METHODS set_status IMPORTING items TYPE ty_items.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD calculatetotal.
    LOOP AT keys INTO DATA(key).
      READ ENTITIES OF z_r_rl_order IN LOCAL MODE
        ENTITY Order BY \_Item FIELDS ( Amount ) WITH VALUE #( ( %tky = key-%tky ) )
        RESULT DATA(items).
      LOOP AT items INTO DATA(item).
        total = total + item-Amount.
      ENDLOOP.
    ENDLOOP.
  ENDMETHOD.

  METHOD releaseitems.
    set_status( items ).
  ENDMETHOD.

  METHOD set_status.
    LOOP AT items INTO DATA(item) GROUP BY item-OrderID.
      IF item-Status = 'N'.
        MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
          ENTITY Item UPDATE FIELDS ( Status ) WITH VALUE #( ( %tky = item-%tky Status = 'R' ) ).
      ENDIF.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.

CLASS lsc_order DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.

CLASS lsc_order IMPLEMENTATION.
  METHOD save_modified.
    SELECT order_id FROM z_rl_queue INTO @DATA(order_id).
      READ ENTITY IN LOCAL MODE z_r_rl_order
        FIELDS ( Status ) WITH VALUE #( ( OrderID = order_id ) ) RESULT DATA(orders).
    ENDSELECT.
  ENDMETHOD.
ENDCLASS.
