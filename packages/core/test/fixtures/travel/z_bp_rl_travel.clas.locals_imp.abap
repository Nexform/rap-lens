CLASS lhc_travel DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_global_authorizations FOR GLOBAL AUTHORIZATION
      IMPORTING REQUEST requested_authorizations FOR Travel RESULT result.
    METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION
      IMPORTING keys REQUEST requested_authorizations FOR Travel RESULT result.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Travel RESULT result.
    METHODS accepttravel FOR MODIFY
      IMPORTING keys FOR ACTION Travel~acceptTravel RESULT result.
    METHODS rejecttravel FOR MODIFY
      IMPORTING keys FOR ACTION Travel~rejectTravel RESULT result.
    METHODS recalctotalprice FOR MODIFY
      IMPORTING keys FOR ACTION Travel~recalcTotalPrice.
    METHODS settravelid FOR DETERMINE ON SAVE
      IMPORTING keys FOR Travel~setTravelId.
    METHODS setstatusopen FOR DETERMINE ON MODIFY
      IMPORTING keys FOR Travel~setStatusOpen.
    METHODS calculatetotalprice FOR DETERMINE ON MODIFY
      IMPORTING keys FOR Travel~calculateTotalPrice.
    METHODS validatedates FOR VALIDATE ON SAVE
      IMPORTING keys FOR Travel~validateDates.
    METHODS validatecurrency FOR VALIDATE ON SAVE
      IMPORTING keys FOR Travel~validateCurrency.
ENDCLASS.

CLASS lhc_travel IMPLEMENTATION.

  METHOD get_global_authorizations.
  ENDMETHOD.

  METHOD get_instance_authorizations.
  ENDMETHOD.

  METHOD get_instance_features.
  ENDMETHOD.

  METHOD accepttravel.
    MODIFY ENTITIES OF z_r_rl_travel IN LOCAL MODE
      ENTITY Travel
        UPDATE FIELDS ( OverallStatus )
        WITH VALUE #( FOR key IN keys ( %tky = key-%tky OverallStatus = 'A' ) ).
  ENDMETHOD.

  METHOD rejecttravel.
    MODIFY ENTITIES OF z_r_rl_travel IN LOCAL MODE
      ENTITY Travel
        UPDATE FIELDS ( OverallStatus )
        WITH VALUE #( FOR key IN keys ( %tky = key-%tky OverallStatus = 'X' ) ).
  ENDMETHOD.

  METHOD recalctotalprice.
    " A comment that mentions MODIFY ENTITIES must not count.
    MODIFY ENTITIES OF z_r_rl_travel IN LOCAL MODE
      ENTITY Travel
        UPDATE FIELDS ( TotalPrice )
        WITH VALUE #( FOR key IN keys ( %tky = key-%tky TotalPrice = 0 ) ).
  ENDMETHOD.

  METHOD settravelid.
  ENDMETHOD.

  METHOD setstatusopen.
    MODIFY ENTITIES OF z_r_rl_travel IN LOCAL MODE
      ENTITY Travel
        UPDATE FIELDS ( OverallStatus )
        WITH VALUE #( FOR key IN keys ( %tky = key-%tky OverallStatus = 'O' ) ).
  ENDMETHOD.

  METHOD calculatetotalprice.
    MODIFY ENTITIES OF z_r_rl_travel IN LOCAL MODE
      ENTITY Travel
        EXECUTE recalcTotalPrice
        FROM CORRESPONDING #( keys ).
  ENDMETHOD.

  METHOD validatedates.
    READ ENTITIES OF z_r_rl_travel IN LOCAL MODE
      ENTITY Travel
        FIELDS ( BeginDate EndDate ) WITH CORRESPONDING #( keys )
      RESULT DATA(travels).
  ENDMETHOD.

  METHOD validatecurrency.
  ENDMETHOD.

ENDCLASS.
