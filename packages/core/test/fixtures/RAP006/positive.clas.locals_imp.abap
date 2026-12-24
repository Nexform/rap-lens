CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setstatus FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setStatus.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    READ ENTITIES OF z_r_rl_order
      ENTITY Order FIELDS ( Status ) WITH CORRESPONDING #( keys ) RESULT DATA(orders)
      ENTITY Order BY \_Item FIELDS ( Status ) WITH CORRESPONDING #( keys ) RESULT DATA(items).
  ENDMETHOD.

  METHOD setstatus.
    MODIFY ENTITY z_r_rl_order UPDATE FIELDS ( Status )
      WITH VALUE #( FOR key IN keys ( %tky = key-%tky Status = 'N' ) ).
  ENDMETHOD.
ENDCLASS.
