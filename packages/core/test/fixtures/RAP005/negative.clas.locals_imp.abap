CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION
      IMPORTING keys REQUEST requested_authorizations FOR Order RESULT result.
    METHODS releaseall FOR MODIFY IMPORTING keys FOR ACTION Order~releaseAll.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setnumber FOR DETERMINE ON SAVE IMPORTING keys FOR Order~setNumber.
    METHODS setprice FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setPrice.
    METHODS checkduplicate FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDuplicate.
    METHODS checkdelete FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkDelete.
    METHODS checkstatus FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkStatus.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_instance_authorizations.
    " The before image: who may change the order depends on what is saved.
    SELECT order_id, plant FROM z_rl_order FOR ALL ENTRIES IN @keys WHERE order_id = @keys-OrderID
      INTO TABLE @DATA(orders).
  ENDMETHOD.

  METHOD releaseall.
    " A static action has no instance to read.
    SELECT order_id FROM z_rl_order WHERE customer_id = @( keys[ 1 ]-%param-CustomerID )
      INTO TABLE @DATA(orders).
  ENDMETHOD.

  METHOD release.
    " Other instances, by what the user did.
    SELECT order_id FROM z_rl_order WHERE changed_by = @sy-uname INTO TABLE @DATA(mine).
    " Items by association count as read, whatever the entity is called.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order BY \_Item FIELDS ( Status ) WITH CORRESPONDING #( keys ) RESULT DATA(items).
    SELECT item_id, status FROM z_rl_orderitem FOR ALL ENTRIES IN @items WHERE item_id = @items-ItemID
      INTO TABLE @DATA(saved_items).
  ENDMETHOD.

  METHOD setnumber.
    SELECT SINGLE FROM z_rl_order FIELDS MAX( order_no ) WHERE plant = @plant-id INTO @DATA(highest).
  ENDMETHOD.

  METHOD setprice.
    " Data of another object.
    SELECT product_id, price FROM z_rl_product FOR ALL ENTRIES IN @keys WHERE product_id = @keys-ProductID
      INTO TABLE @DATA(prices).
  ENDMETHOD.

  METHOD checkduplicate.
    SELECT order_id FROM z_rl_order AS other INNER JOIN @orders AS own
      ON other~reference = own~Reference AND other~order_id <> own~OrderID
      INTO TABLE @DATA(duplicates).
  ENDMETHOD.

  METHOD checkdelete.
    " A deleted order is no longer in the buffer.
    SELECT order_id, status FROM z_rl_order FOR ALL ENTRIES IN @keys WHERE order_id = @keys-OrderID
      INTO TABLE @DATA(orders).
  ENDMETHOD.

  METHOD checkstatus.
    " Old and new state are compared.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Status ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    SELECT order_id, status FROM z_rl_order FOR ALL ENTRIES IN @orders WHERE order_id = @orders-OrderID
      INTO TABLE @DATA(saved).
  ENDMETHOD.
ENDCLASS.
