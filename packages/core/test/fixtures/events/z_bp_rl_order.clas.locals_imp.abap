CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION
      IMPORTING keys REQUEST requested_authorizations FOR Order RESULT result.
    METHODS release FOR MODIFY
      IMPORTING keys FOR ACTION Order~release RESULT result.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.

  METHOD get_instance_authorizations.
  ENDMETHOD.

  METHOD release.
  ENDMETHOD.

ENDCLASS.

CLASS lsc_order DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.

CLASS lsc_order IMPLEMENTATION.

  METHOD save_modified.
    IF update-order IS NOT INITIAL.
      RAISE ENTITY EVENT z_r_rl_order~Released
        FROM VALUE #( FOR order IN update-order
                      ( %key   = order-%key
                        %param = VALUE #( ReleasedBy = order-LastChangedBy ) ) ).
    ENDIF.
    IF delete-order IS NOT INITIAL.
      RAISE ENTITY EVENT Order~Cancelled
        FROM VALUE #( FOR order IN delete-order ( %key = order-%key ) ).
    ENDIF.
  ENDMETHOD.

ENDCLASS.
