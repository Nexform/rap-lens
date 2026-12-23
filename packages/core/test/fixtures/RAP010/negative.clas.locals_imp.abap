CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS setstatus FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setStatus.
    METHODS setcurrency FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~setCurrency.
    METHODS calculatenet FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateNet.
    METHODS calculategross FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateGross.
    METHODS calculatetotal FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateTotal.
    METHODS copyitems FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~copyItems.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD setstatus.
    " Only an empty status is filled, so the second run has nothing to do.
    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order FIELDS ( Status ) WITH CORRESPONDING #( keys ) RESULT DATA(orders).
    DELETE orders WHERE Status IS NOT INITIAL.
    CHECK orders IS NOT INITIAL.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order UPDATE FIELDS ( Status ) WITH VALUE #( FOR order IN orders ( %tky = order-%tky Status = 'N' ) ).
  ENDMETHOD.

  METHOD setcurrency.
    LOOP AT orders INTO DATA(order).
      IF order-currency <> to_upper( order-currency ).
        APPEND VALUE #( %tky = order-%tky Currency = to_upper( order-currency ) ) TO updates.
      ENDIF.
    ENDLOOP.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Currency ) WITH updates.
  ENDMETHOD.

  METHOD calculatenet.
    " One condition anywhere on the way ends it.
    updates = VALUE #( FOR order IN orders WHERE ( net <> new_net ) ( %tky = order-%tky Net = new_net ) ).
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Net ) WITH updates.
  ENDMETHOD.

  METHOD calculategross.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Gross ) WITH updates.
  ENDMETHOD.

  METHOD calculatetotal.
    " Writes a field that triggers only a validation.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Total ) WITH updates.
  ENDMETHOD.

  METHOD copyitems.
    " Changes another entity, and another business object.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Item UPDATE FIELDS ( Plant ) WITH items.
    MODIFY ENTITIES OF z_r_rl_delivery ENTITY Order UPDATE FIELDS ( Plant ) WITH deliveries.
  ENDMETHOD.
ENDCLASS.
