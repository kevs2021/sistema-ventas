const reports=db.getSiblingDB('usnack_reports');
reports.createUser({user:'reports_runtime',pwd:process.env.REPORTS_PASSWORD,roles:[{role:'readWrite',db:'usnack_reports'}]});
for (const name of ['sales','purchases','expenses']) {
  reports.createCollection(name,{validator:{$jsonSchema:{bsonType:'object',required:['_id'],properties:{_id:{bsonType:'string'}}}},validationAction:'error'});
  reports[name].createIndex({created_at:-1});
}
reports.createCollection('metadata');
