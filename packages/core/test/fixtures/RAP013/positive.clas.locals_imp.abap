CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setnumber FOR DETERMINE ON SAVE IMPORTING keys FOR Order~setNumber.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    UPDATE z_rl_order SET status = 'R' WHERE order_id = @( keys[ 1 ]-OrderID ).
    INSERT z_rl_log FROM @( VALUE #( order_id = keys[ 1 ]-OrderID ) ).
    INSERT INTO z_rl_log VALUES @entry.
    MODIFY z_rl_queue FROM TABLE @entries.
    DELETE FROM z_rl_queue WHERE order_id = @( keys[ 1 ]-OrderID ).
    DELETE z_rl_queue FROM TABLE @entries.
    MODIFY (table_name) FROM TABLE @entries.
    CALL FUNCTION 'Z_RL_POST' IN UPDATE TASK TABLES entries = entries.
    RAISE ENTITY EVENT z_r_rl_order~Released FROM VALUE #( FOR key IN keys ( OrderID = key-OrderID ) ).
  ENDMETHOD.

  METHOD setnumber.
    UPDATE (table_name) SET last_number = last_number + 1.
  ENDMETHOD.
ENDCLASS.

CLASS lsc_order DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS check_before_save REDEFINITION.
ENDCLASS.

CLASS lsc_order IMPLEMENTATION.
  METHOD check_before_save.
    INSERT z_rl_log FROM TABLE @entries ACCEPTING DUPLICATE KEYS.
  ENDMETHOD.
ENDCLASS.
