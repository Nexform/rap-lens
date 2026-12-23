CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS calculatetotal FOR DETERMINE ON MODIFY IMPORTING keys FOR Order~calculateTotal.
    METHODS releaseitems FOR MODIFY IMPORTING keys FOR ACTION Order~releaseItems.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD calculatetotal.
    DATA updates TYPE TABLE FOR UPDATE z_r_rl_order.

    READ ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order BY \_Item FIELDS ( Amount ) WITH CORRESPONDING #( keys )
      RESULT DATA(items).
    LOOP AT items INTO DATA(item).
      READ TABLE updates ASSIGNING FIELD-SYMBOL(<update>) WITH KEY id COMPONENTS %tky = item-%tky.
      " MODIFY ENTITIES here would run once per item.
      <update>-Total = <update>-Total + item-Amount.
      MODIFY TABLE updates FROM <update>.
    ENDLOOP.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE
      ENTITY Order UPDATE FIELDS ( Total ) WITH updates.
  ENDMETHOD.

  METHOD releaseitems.
    " Level by level through a hierarchy: each pass reads all instances of one level.
    WHILE parents IS NOT INITIAL.
      READ ENTITIES OF z_r_rl_order IN LOCAL MODE
        ENTITY Item BY \_Child ALL FIELDS WITH CORRESPONDING #( parents )
        RESULT DATA(children).
      parents = CORRESPONDING #( children ).
    ENDWHILE.
  ENDMETHOD.
ENDCLASS.
