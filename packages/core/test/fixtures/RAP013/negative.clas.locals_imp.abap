CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setnumber FOR DETERMINE ON SAVE IMPORTING keys FOR Order~setNumber.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    " Statements for internal tables, and a variable that is called like a statement.
    DATA update TYPE TABLE FOR UPDATE z_r_rl_order.
    update = CORRESPONDING #( keys ).
    INSERT VALUE #( order_id = '1' ) INTO TABLE entries.
    INSERT LINES OF others INTO TABLE entries.
    INSERT entry INTO entries INDEX 1.
    MODIFY TABLE entries FROM entry.
    MODIFY entries FROM entry INDEX 1.
    DELETE entries FROM 5.
    DELETE entries WHERE order_id = '1'.
    DELETE TABLE entries FROM entry.
    DELETE ADJACENT DUPLICATES FROM entries.
    DELETE FROM MEMORY ID 'Z_RL'.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order UPDATE FIELDS ( Status ) WITH update DELETE FROM CORRESPONDING #( keys ).
    CALL FUNCTION 'Z_RL_CHECK' TABLES entries = entries.
  ENDMETHOD.

  METHOD setnumber.
    " A log on a secondary connection stays, whatever becomes of the order.
    INSERT z_rl_log CONNECTION r3$log FROM TABLE @entries.
    INSERT z_rl_log FROM TABLE @entries CONNECTION r3$log.
  ENDMETHOD.
ENDCLASS.

CLASS lsc_order DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.

CLASS lsc_order IMPLEMENTATION.
  METHOD save_modified.
    " The place for all of them.
    INSERT z_rl_log FROM TABLE @entries.
    CALL FUNCTION 'Z_RL_POST' IN UPDATE TASK TABLES entries = entries.
    RAISE ENTITY EVENT z_r_rl_order~Released FROM VALUE #( FOR order IN update-order ( OrderID = order-OrderID ) ).
  ENDMETHOD.
ENDCLASS.
