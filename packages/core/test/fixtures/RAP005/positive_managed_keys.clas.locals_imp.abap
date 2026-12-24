CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS checknumber FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkNumber.
    METHODS checkstatus FOR VALIDATE ON SAVE IMPORTING keys FOR Order~checkStatus.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD checknumber.
    " Is the number taken? It is not the key, so the SELECT looks for other orders.
    SELECT order_no FROM z_rl_order FOR ALL ENTRIES IN @orders WHERE order_no = @orders-OrderNo
      INTO TABLE @DATA(taken).
  ENDMETHOD.

  METHOD checkstatus.
    SELECT status FROM z_rl_order FOR ALL ENTRIES IN @keys WHERE order_uuid = @keys-%key-OrderUUID
      INTO TABLE @DATA(states).
  ENDMETHOD.
ENDCLASS.
