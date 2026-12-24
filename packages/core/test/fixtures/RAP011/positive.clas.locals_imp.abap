CLASS lhc_order DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Order RESULT result.
ENDCLASS.

CLASS lhc_order IMPLEMENTATION.
  METHOD get_instance_features.
    result = VALUE #( FOR order IN orders
      ( %tky                = order-%tky
        %features-%update   = COND #( WHEN order-Status = 'R' THEN if_abap_behv=>fc-o-disabled )
        %field-CustomerID   = COND #( WHEN order-Status = 'R' THEN if_abap_behv=>fc-f-read_only )
        " %delete, %action-Edit and the create by association were forgotten.
        %action-release     = COND #( WHEN order-Status = 'R' THEN if_abap_behv=>fc-o-disabled )
        %action-cancelItems = if_abap_behv=>fc-o-enabled ) ).
  ENDMETHOD.
ENDCLASS.
