CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS recalculate FOR MODIFY IMPORTING keys FOR ACTION Order~recalculate.
    METHODS setstatus FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setStatus.
    METHODS roundamount FOR DETERMINE ON SAVE IMPORTING keys FOR Order~roundAmount.
    METHODS calculatenet FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateNet.
    METHODS calculategross FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateGross.
    METHODS setpriority FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setPriority.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD recalculate.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order UPDATE FIELDS ( Priority ) WITH VALUE #( FOR key IN keys ( %tky = key-%tky Priority = 1 ) ).
  ENDMETHOD.

  METHOD setstatus.
    " Any update is a trigger, also the one that the handler makes itself.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order UPDATE FIELDS ( Status ) WITH VALUE #( FOR key IN keys ( %tky = key-%tky Status = 'N' ) ).
  ENDMETHOD.

  METHOD roundamount.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Amount ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    IF orders IS INITIAL.
      RETURN.
    ENDIF.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order UPDATE FIELDS ( Amount )
      WITH VALUE #( FOR order IN orders ( %tky = order-%tky Amount = round( val = order-Amount dec = 0 ) ) ).
  ENDMETHOD.

  METHOD calculatenet.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Net ) WITH updates.
  ENDMETHOD.

  METHOD calculategross.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Gross ) WITH updates.
  ENDMETHOD.

  METHOD setpriority.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order EXECUTE recalculate FROM CORRESPONDING #( keys ).
  ENDMETHOD.
ENDCLASS.
