CLASS lhc_invoice DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_global_authorizations FOR GLOBAL AUTHORIZATION
      IMPORTING REQUEST requested_authorizations FOR Invoice RESULT result.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Invoice RESULT result.
    METHODS precheck_create FOR PRECHECK
      IMPORTING entities FOR CREATE Invoice.
    METHODS create FOR MODIFY
      IMPORTING entities FOR CREATE Invoice.
    METHODS change FOR MODIFY
      IMPORTING updates FOR UPDATE Invoice
                deletes FOR DELETE Invoice.
    METHODS read FOR READ
      IMPORTING keys FOR READ Invoice RESULT result.
    METHODS lock FOR LOCK
      IMPORTING keys FOR LOCK Invoice.
    METHODS rba_item FOR READ
      IMPORTING keys_rba FOR READ Invoice\_Item FULL result_requested RESULT result LINK association_links.
    METHODS cba_item FOR MODIFY
      IMPORTING entities_cba FOR CREATE Invoice\_Item.
    METHODS earlynumbering_cba_item FOR NUMBERING
      IMPORTING entities FOR CREATE Invoice\_Item.
    METHODS post FOR MODIFY
      IMPORTING keys FOR ACTION Invoice~post RESULT result.
ENDCLASS.

CLASS lhc_invoice IMPLEMENTATION.

  METHOD get_global_authorizations.
  ENDMETHOD.

  METHOD get_instance_features.
  ENDMETHOD.

  METHOD precheck_create.
  ENDMETHOD.

  METHOD create.
  ENDMETHOD.

  METHOD change.
  ENDMETHOD.

  METHOD read.
  ENDMETHOD.

  METHOD lock.
  ENDMETHOD.

  METHOD rba_item.
  ENDMETHOD.

  METHOD cba_item.
  ENDMETHOD.

  METHOD earlynumbering_cba_item.
  ENDMETHOD.

  METHOD post.
  ENDMETHOD.

ENDCLASS.

CLASS lhc_item DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS update FOR MODIFY
      IMPORTING entities FOR UPDATE Item.
    METHODS delete FOR MODIFY
      IMPORTING keys FOR DELETE Item.
    METHODS read FOR READ
      IMPORTING keys FOR READ Item RESULT result.
ENDCLASS.

CLASS lhc_item IMPLEMENTATION.

  METHOD update.
  ENDMETHOD.

  METHOD delete.
  ENDMETHOD.

  METHOD read.
  ENDMETHOD.

ENDCLASS.

CLASS lsc_invoice DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS cleanup REDEFINITION.
    METHODS save REDEFINITION.
    METHODS adjust_numbers REDEFINITION.
    METHODS check_before_save REDEFINITION.
    METHODS finalize REDEFINITION.
ENDCLASS.

CLASS lsc_invoice IMPLEMENTATION.

  METHOD finalize.
  ENDMETHOD.

  METHOD check_before_save.
  ENDMETHOD.

  METHOD adjust_numbers.
  ENDMETHOD.

  METHOD save.
  ENDMETHOD.

  METHOD cleanup.
  ENDMETHOD.

ENDCLASS.
