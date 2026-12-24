@EndUserText.label: 'Travel, interface'
@AccessControl.authorizationCheck: #NOT_REQUIRED
define root view entity Z_I_RL_TRAVEL
  provider contract transactional_interface
  as projection on Z_R_RL_TRAVEL
{
  key TravelUUID,
      TravelID,
      BeginDate,
      EndDate,
      OverallStatus,
      LocalLastChangedAt,
      LastChangedAt
}
