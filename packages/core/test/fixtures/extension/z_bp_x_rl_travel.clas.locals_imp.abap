CLASS lhc_travel DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_features FOR INSTANCE FEATURES
      IMPORTING keys REQUEST requested_features FOR Travel RESULT result.
    METHODS rate FOR MODIFY IMPORTING keys FOR ACTION Travel~zzRate RESULT result.
    METHODS setregion FOR DETERMINE ON MODIFY IMPORTING keys FOR Travel~zzSetRegion.
    METHODS checkregion FOR VALIDATE ON SAVE IMPORTING keys FOR Travel~zzCheckRegion.
ENDCLASS.

CLASS lhc_travel IMPLEMENTATION.
  METHOD get_instance_features.
    result = VALUE #( FOR key IN keys ( %tky = key-%tky %action-zzRate = if_abap_behv=>fc-o-enabled ) ).
  ENDMETHOD.

  METHOD rate.
    MODIFY ENTITIES OF z_i_rl_travel IN LOCAL MODE
      ENTITY Travel UPDATE FIELDS ( ZZRating CurrencyCode ) WITH ratings.
  ENDMETHOD.

  METHOD setregion.
    MODIFY ENTITIES OF z_i_rl_travel IN LOCAL MODE
      ENTITY Travel UPDATE FIELDS ( ZZRegion ) WITH regions.
  ENDMETHOD.

  METHOD checkregion.
    " TravelID is read-only in the behavior definition that is extended.
    READ ENTITIES OF z_i_rl_travel IN LOCAL MODE
      ENTITY Travel FIELDS ( ZZRegion TravelID ) WITH CORRESPONDING #( keys ) RESULT DATA(travels).
    LOOP AT travels INTO DATA(travel) WHERE ZZRegion IS INITIAL.
      IF travel-TravelID IS NOT INITIAL.
        APPEND VALUE #( %tky = travel-%tky ) TO failed-travel.
        APPEND VALUE #( %tky = travel-%tky %state_area = 'REGION' %msg = message ) TO reported-travel.
      ENDIF.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.

CLASS lhc_note DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS checktext FOR VALIDATE ON SAVE IMPORTING keys FOR Note~zzCheckText.
ENDCLASS.

CLASS lhc_note IMPLEMENTATION.
  METHOD checktext.
    READ ENTITIES OF z_i_rl_travel IN LOCAL MODE
      ENTITY Note FIELDS ( Text ) WITH CORRESPONDING #( keys ) RESULT DATA(notes).
  ENDMETHOD.
ENDCLASS.

CLASS lsc_travel DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.

CLASS lsc_travel IMPLEMENTATION.
  METHOD save_modified.
    RAISE ENTITY EVENT z_i_rl_travel~zzRated FROM VALUE #( FOR travel IN update-travel ( TravelUUID = travel-TravelUUID ) ).
  ENDMETHOD.
ENDCLASS.
