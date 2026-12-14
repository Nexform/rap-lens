CLASS zbp_rl_order DEFINITION PUBLIC ABSTRACT FINAL FOR BEHAVIOR OF z_r_rl_order.
  PUBLIC SECTION.
    CLASS-METHODS on_released FOR EVENT released OF zcl_rl_order_events IMPORTING order_id.
ENDCLASS.

CLASS zbp_rl_order IMPLEMENTATION.

  METHOD on_released.
  ENDMETHOD.

ENDCLASS.
