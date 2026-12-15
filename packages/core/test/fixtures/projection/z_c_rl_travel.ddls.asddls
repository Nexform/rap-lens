@EndUserText.label: 'Travel, projection'
@AccessControl.authorizationCheck: #NOT_REQUIRED
@Metadata.allowExtensions: true
define root view entity Z_C_RL_TRAVEL
  provider contract transactional_query
  as projection on Z_R_RL_TRAVEL
{
  key TravelUUID,
      TravelID,
      BeginDate,
      EndDate,
      BookingFee,
      TotalPrice,
      CurrencyCode,
      OverallStatus,
      LocalLastChangedAt,
      LastChangedAt
}
