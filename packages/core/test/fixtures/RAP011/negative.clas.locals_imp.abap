CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_features FOR FEATURES
      IMPORTING keys REQUEST requested_features FOR Order RESULT result.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_features.
    LOOP AT orders INTO DATA(order).
      APPEND VALUE #( %tky = order-%tky ) TO result ASSIGNING FIELD-SYMBOL(<feature>).
      <feature>-%features = VALUE #(
        %update         = allowed
        %delete         = allowed
        %assoc-_item    = allowed
        %field-discount = read_only
        %field-customerid = read_only
        %action-release = allowed
        %action-cancel  = allowed ).
      IF requested_features-%action-edit = if_abap_behv=>mk-on.
        <feature>-%action-edit = allowed.
      ENDIF.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.
