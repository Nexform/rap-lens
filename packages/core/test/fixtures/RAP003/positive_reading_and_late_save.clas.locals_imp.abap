CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Order RESULT result.
    METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION
      IMPORTING keys REQUEST requested_authorizations FOR Order RESULT result.
    METHODS precheck_update FOR PRECHECK IMPORTING entities FOR UPDATE Order.
    METHODS lock FOR LOCK IMPORTING keys FOR LOCK Order.
    METHODS gettotal FOR READ IMPORTING keys FOR FUNCTION Order~getTotal RESULT result.
    METHODS release FOR MODIFY IMPORTING keys FOR ACTION Order~release.
    METHODS setdefaults FOR DETERMINE ON SAVE IMPORTING keys FOR Order~setDefaults.
    METHODS change IMPORTING keys TYPE ty_keys.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_instance_features.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD get_instance_authorizations.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD precheck_update.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD lock.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD gettotal.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order EXECUTE release FROM CORRESPONDING #( keys ).
  ENDMETHOD.

  METHOD release.
    " Actions, determinations and helper methods may change data.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD setdefaults.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD change.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.
ENDCLASS.

CLASS lsc_order DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS finalize REDEFINITION.
    METHODS check_before_save REDEFINITION.
    METHODS save_modified REDEFINITION.
    METHODS cleanup REDEFINITION.
ENDCLASS.

CLASS lsc_order IMPLEMENTATION.
  METHOD finalize.
    " The last step in which data can change.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD check_before_save.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.

  METHOD save_modified.
    MODIFY ENTITIES OF z_r_rl_delivery ENTITY Delivery CREATE FROM deliveries.
  ENDMETHOD.

  METHOD cleanup.
    MODIFY ENTITIES OF z_r_rl_order IN LOCAL MODE ENTITY Order UPDATE FIELDS ( Status ) WITH updates.
  ENDMETHOD.
ENDCLASS.
