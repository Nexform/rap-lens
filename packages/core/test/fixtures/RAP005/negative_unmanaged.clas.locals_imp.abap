CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    " An unmanaged business object reads its data itself.
    SELECT order_id, status FROM z_rl_order FOR ALL ENTRIES IN @keys WHERE order_id = @keys-OrderID
      INTO TABLE @DATA(orders).
  ENDMETHOD.
ENDCLASS.
