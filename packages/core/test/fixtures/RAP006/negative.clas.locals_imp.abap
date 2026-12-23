CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setstatus FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setStatus.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD release.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Status ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    MODIFY ENTITIES OF z_r_rl_order PRIVILEGED
      ENTITY Order UPDATE FIELDS ( Status ) WITH VALUE #( ( %tky = keys[ 1 ]-%tky Status = 'R' ) ).
    " Another business object: its checks have to run.
    MODIFY ENTITIES OF z_r_rl_delivery
      ENTITY Order EXECUTE create_from_order FROM CORRESPONDING #( keys ).
    MODIFY ENTITIES OPERATIONS operations.
  ENDMETHOD.

  METHOD setstatus.
    MODIFY ENTITY IN LOCAL MODE z_r_rl_order UPDATE FIELDS ( Status )
      WITH VALUE #( FOR key IN keys ( %tky = key-%tky Status = 'N' ) ).
  ENDMETHOD.
ENDCLASS.
