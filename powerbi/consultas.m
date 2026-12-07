// Guardar como función USnackDatos. Credenciales en el cuadro de origen de datos.
// Crear consultas: USnackDatos("sales"), USnackDatos("purchases"), USnackDatos("expenses").
(dataset as text) as table =>
let
    Allowed = if List.Contains({"sales", "purchases", "expenses"}, dataset)
              then dataset else error "Dataset no permitido",
    Source = Json.Document(Web.Contents("http://localhost:8088", [RelativePath="api/reports/bi/" & Allowed])),
    Columns = if Allowed = "sales" then {"sale_id","created_at","status","total","currency","payment_method"}
              else if Allowed = "purchases" then {"purchase_id","created_at","supplier_name","total","currency"}
              else {"expense_id","occurred_at","description","category_name","amount","currency"},
    Rows = Table.FromRecords(Source, Columns, MissingField.UseNull),
    Amount = if Allowed = "expenses" then "amount" else "total",
    DateColumn = if Allowed = "expenses" then "occurred_at" else "created_at",
    Types = Table.TransformColumnTypes(Rows, {{Amount, Currency.Type},{DateColumn, type datetimezone}}, "en-US"),
    LocalDate = Table.AddColumn(Types, "Fecha", each Date.From(DateTimeZone.SwitchZone(Record.Field(_, DateColumn), -4)), type date)
in
    LocalDate
