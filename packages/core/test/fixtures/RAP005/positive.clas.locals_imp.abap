CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Order RESULT result.
    METHODS calculatetotal FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateTotal.
    METHODS validateitems FOR VALIDATE ON SAVE IMPORTING keys FOR Order~validateItems.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_instance_features.
    SELECT order_id, status FROM z_rl_order
      FOR ALL ENTRIES IN @keys
      WHERE order_id = @keys-OrderID
      INTO TABLE @DATA(orders).
  ENDMETHOD.

  METHOD calculatetotal.
    " The parent is read with EML, its items are not.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Discount ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    LOOP AT orders ASSIGNING FIELD-SYMBOL(<order>).
      SELECT amount FROM z_rl_orderitem WHERE order_id = @<order>-OrderID INTO TABLE @DATA(items).
    ENDLOOP.
  ENDMETHOD.

  METHOD validateitems.
    SELECT item~item_id FROM z_rl_product AS product
      INNER JOIN Z_R_RL_ORDERITEM AS item ON item~product_id = product~product_id
      WHERE item~order_id = @( keys[ 1 ]-OrderID )
      INTO TABLE @DATA(items).
  ENDMETHOD.

  METHOD release.
    SELECT FROM z_rl_order_d AS draft INNER JOIN @keys AS key ON key~OrderID = draft~orderid
      FIELDS draft~status INTO TABLE @DATA(states).
  ENDMETHOD.
ENDCLASS.
